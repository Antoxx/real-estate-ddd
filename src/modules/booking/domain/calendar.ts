import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { overlaps, type DateRange } from '../../../shared/kernel/dates.ts';
import { conflict } from '../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../shared/kernel/ids.ts';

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

    /** Takes the dates or fails with `dates_unavailable`. Expired holds are dropped first. */
    reserve(entry: CalendarEntry, now: Date): void {
        this.#entries = this.#liveEntries(now);
        if (this.#entries.some((existing) => overlaps(existing.range, entry.range))) {
            throw conflict('dates_unavailable', 'The dates are not available');
        }
        this.#entries.push(entry);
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
        this.#entries = this.#entries.filter((entry) => entry.ref !== ref);
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): CalendarSnapshot {
        return { id: this.id, version: this.version, entries: this.#entries.map((e) => ({ ...e })) };
    }

    #liveEntries(now: Date): CalendarEntry[] {
        const nowIso = now.toISOString();
        return this.#entries.filter((entry) => entry.expiresAt === null || entry.expiresAt > nowIso);
    }
}
