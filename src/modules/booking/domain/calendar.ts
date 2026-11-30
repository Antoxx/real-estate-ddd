import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { overlaps, type DateRange } from '../../../shared/kernel/dates.ts';
import { conflict } from '../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../shared/kernel/ids.ts';
import type { DatesReleased, DatesTaken } from './events.ts';

/**
 * hold    - dates kept for a booking request until the owner answers or the hold expires;
 * booking - dates of a confirmed booking;
 * block   - dates taken for another reason, for example a long-term lease.
 */
export type EntryKind = 'hold' | 'booking' | 'block';

export type CalendarEntry = {
    /** The id of the booking or the deal that occupies the dates. */
    ref: string;
    kind: EntryKind;
    range: DateRange;
    /** ISO timestamp. Only a hold expires. */
    expiresAt: string | null;
};

export type CalendarSnapshot = {
    entries: CalendarEntry[];
} & Snapshot<ListingId>;

/**
 * The occupied dates of one short-term listing. This aggregate owns the main invariant of
 * the context: no two entries overlap. Its id is the listing id, and every change goes
 * through an optimistic lock, so two concurrent reservations cannot both succeed.
 */
export class Calendar extends AggregateRoot<ListingId> {
    #entries: CalendarEntry[];

    private constructor(id: ListingId, version: number, entries: CalendarEntry[]) {
        super(id, version);
        this.#entries = entries;
    }

    /** The calendar of a listing nobody has booked yet. */
    static empty(listingId: ListingId): Calendar {
        return new Calendar(listingId, 0, []);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: CalendarSnapshot): Calendar {
        return new Calendar(s.id, s.version, [...s.entries]);
    }

    /** Whether nothing live overlaps the range; expired holds do not count. */
    isFree(range: DateRange, now: Date): boolean {
        return !this.#liveEntries(now).some((entry) => overlaps(entry.range, range));
    }

    /** Whether dates are taken under the reference, expired or not. */
    has(ref: string): boolean {
        return this.#entries.some((entry) => entry.ref === ref);
    }

    /** Takes the dates or fails with `dates_unavailable`. Expired holds are dropped first. */
    reserve(entry: CalendarEntry, now: Date): void {
        const live = this.#liveEntries(now);
        if (live.some((existing) => overlaps(existing.range, entry.range))) {
            throw conflict('dates_unavailable', 'The dates are not available');
        }
        for (const expired of this.#entries.filter((existing) => !live.includes(existing))) {
            this.#recordReleased(expired.ref);
        }
        this.#entries = [...live, entry];
        const taken: DatesTaken = {
            type: 'booking.dates_taken',
            listingId: this.id,
            ref: entry.ref,
            range: entry.range,
        };
        this.record(taken);
    }

    /**
     * Records every entry as taken once more, without changing anything. For a listener that
     * lost track of the calendar and has to hear all of it again.
     */
    restate(): void {
        for (const entry of this.#entries) {
            const taken: DatesTaken = {
                type: 'booking.dates_taken',
                listingId: this.id,
                ref: entry.ref,
                range: entry.range,
            };
            this.record(taken);
        }
    }

    /** Turns the hold of a confirmed booking into a permanent entry. */
    confirm(ref: string): void {
        const entry = this.#entries.find((candidate) => candidate.ref === ref);
        if (!entry) {
            throw conflict('hold_lost', 'The dates are no longer held for this booking');
        }
        entry.kind = 'booking';
        entry.expiresAt = null;
    }

    /** Frees the dates of a rejected, cancelled or expired booking. */
    release(ref: string): void {
        if (!this.#entries.some((entry) => entry.ref === ref)) {
            return;
        }
        this.#entries = this.#entries.filter((entry) => entry.ref !== ref);
        this.#recordReleased(ref);
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): CalendarSnapshot {
        return { id: this.id, version: this.version, entries: this.#entries.map((e) => ({ ...e })) };
    }

    #recordReleased(ref: string): void {
        const released: DatesReleased = { type: 'booking.dates_released', listingId: this.id, ref };
        this.record(released);
    }

    #liveEntries(now: Date): CalendarEntry[] {
        const nowIso = now.toISOString();
        return this.#entries.filter((entry) => entry.expiresAt === null || entry.expiresAt > nowIso);
    }
}
