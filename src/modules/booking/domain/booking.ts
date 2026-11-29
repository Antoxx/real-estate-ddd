import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { nights, toLocalDate, type DateRange } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type BookingId, type ListingId } from '../../../shared/kernel/ids.ts';
import { multiply, type Money } from '../../../shared/kernel/money.ts';
import type { BookingPolicy } from './booking_policy.ts';

export type BookingStatus = 'requested' | 'confirmed' | 'rejected' | 'cancelled' | 'expired';

export type BookingSnapshot = {
    listingId: ListingId;
    guestId: AccountId;
    range: DateRange;
    total: Money;
    status: BookingStatus;
    holdExpiresAt: string | null;
} & Snapshot<BookingId>;

/** A guest's stay. requested -> confirmed | rejected | expired; requested | confirmed -> cancelled. */
export class Booking extends AggregateRoot<BookingId> {
    #status: BookingStatus;
    #holdUntil: string | null;

    private constructor(
        id: BookingId,
        version: number,
        readonly listingId: ListingId,
        readonly guestId: AccountId,
        readonly range: DateRange,
        readonly total: Money,
        status: BookingStatus,
        holdUntil: string | null,
    ) {
        super(id, version);
        this.#status = status;
        this.#holdUntil = holdUntil;
    }

    /**
     * Starts a booking in the status the booking policy of the listing dictates.
     * A stay starts today or later and lasts at least the minimal number of nights.
     */
    static place(input: {
        listingId: ListingId;
        guestId: AccountId;
        range: DateRange;
        nightlyRate: Money;
        minNights: number;
        policy: BookingPolicy;
        now: Date;
    }): Booking {
        invariant(input.range.from >= toLocalDate(input.now), 'dates_in_past', 'A stay cannot start in the past');
        invariant(
            nights(input.range) >= input.minNights,
            'stay_too_short',
            `The minimal stay is ${input.minNights} night(s)`,
        );
        return new Booking(
            newId(),
            0,
            input.listingId,
            input.guestId,
            input.range,
            multiply(input.nightlyRate, nights(input.range)),
            input.policy.initialStatus,
            input.policy.holdExpiresAt(input.now)?.toISOString() ?? null,
        );
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: BookingSnapshot): Booking {
        return new Booking(s.id, s.version, s.listingId, s.guestId, s.range, s.total, s.status, s.holdExpiresAt);
    }

    get status(): BookingStatus {
        return this.#status;
    }

    get holdExpiresAt(): string | null {
        return this.#holdUntil;
    }

    get isActive(): boolean {
        return this.#status === 'requested' || this.#status === 'confirmed';
    }

    /** The host accepts the request; too late once the hold has expired. */
    confirm(now: Date): void {
        this.#assertStatus('confirm', 'requested');
        if (this.#isHoldExpired(now)) {
            throw conflict('hold_expired', 'The booking request has expired');
        }
        this.#finish('confirmed');
    }

    /** The host declines the request. */
    reject(): void {
        this.#assertStatus('reject', 'requested');
        this.#finish('rejected');
    }

    /** The guest or the host calls off a requested or confirmed stay. */
    cancel(): void {
        this.#assertStatus('cancel', 'requested', 'confirmed');
        this.#finish('cancelled');
    }

    /** Returns false when there is nothing to expire, so a sweep may call it blindly. */
    expire(now: Date): boolean {
        if (this.#status !== 'requested' || !this.#isHoldExpired(now)) {
            return false;
        }
        this.#finish('expired');
        return true;
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): BookingSnapshot {
        return {
            id: this.id,
            version: this.version,
            listingId: this.listingId,
            guestId: this.guestId,
            range: this.range,
            total: this.total,
            status: this.#status,
            holdExpiresAt: this.#holdUntil,
        };
    }

    #isHoldExpired(now: Date): boolean {
        return this.#holdUntil !== null && this.#holdUntil <= now.toISOString();
    }

    #finish(status: BookingStatus): void {
        this.#status = status;
        this.#holdUntil = null;
    }

    #assertStatus(action: string, ...allowed: BookingStatus[]): void {
        if (!allowed.includes(this.#status)) {
            throw conflict('invalid_booking_status', `Cannot ${action} a ${this.#status} booking`);
        }
    }
}
