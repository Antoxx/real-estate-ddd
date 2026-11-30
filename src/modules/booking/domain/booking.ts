import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { daysBetween, nights, toLocalDate, type DateRange, type LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type BookingId, type ListingId } from '../../../shared/kernel/ids.ts';
import { multiply, nothing, type Money } from '../../../shared/kernel/money.ts';
import type { BookingPolicy } from './booking_policy.ts';
import { refundFor } from './cancellation_policy.ts';
import type {
    BookingCancelled,
    BookingConfirmed,
    BookingExpired,
    BookingPaymentDue,
    BookingPaymentFailed,
    BookingRejected,
    BookingRequested,
    CancelledBy,
} from './events.ts';

export type BookingStatus =
    'requested' | 'awaiting_payment' | 'confirmed' | 'rejected' | 'cancelled' | 'expired' | 'payment_failed';

export type BookingSnapshot = {
    listingId: ListingId;
    guestId: AccountId;
    range: DateRange;
    total: Money;
    status: BookingStatus;
    holdExpiresAt: string | null;
    /** What goes back to the guest after a cancellation; null while the stay is not cancelled. */
    refund: Money | null;
    /** Why the guest could not be charged; null unless the stay ended as `payment_failed`. */
    paymentFailure: string | null;
} & Snapshot<BookingId>;

/**
 * A guest's stay. requested -> awaiting_payment | rejected | expired; an instant booking starts
 * as awaiting_payment. awaiting_payment -> confirmed | payment_failed; requested | confirmed ->
 * cancelled.
 *
 * While a stay awaits its payment, only the outcome of the payment may change it: money may be
 * on its way, and nobody can call the stay off before it is known whether there is anything to
 * give back.
 */
export class Booking extends AggregateRoot<BookingId> {
    #status: BookingStatus;
    #holdUntil: string | null;

    #refund: Money | null;

    #paymentFailure: string | null;

    private constructor(
        id: BookingId,
        version: number,
        readonly listingId: ListingId,
        readonly guestId: AccountId,
        readonly range: DateRange,
        readonly total: Money,
        status: BookingStatus,
        holdUntil: string | null,
        refund: Money | null = null,
        paymentFailure: string | null = null,
    ) {
        super(id, version);
        this.#status = status;
        this.#holdUntil = holdUntil;
        this.#refund = refund;
        this.#paymentFailure = paymentFailure;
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
        const holdExpiresAt = input.policy.holdExpiresAt(input.now)?.toISOString() ?? null;
        const booking = new Booking(
            newId(),
            0,
            input.listingId,
            input.guestId,
            input.range,
            multiply(input.nightlyRate, nights(input.range)),
            input.policy.initialStatus,
            holdExpiresAt,
        );
        if (holdExpiresAt === null) {
            booking.#recordPaymentDue();
        } else {
            const event: BookingRequested = { ...booking.#facts('booking.requested'), holdExpiresAt };
            booking.record(event);
        }
        return booking;
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: BookingSnapshot): Booking {
        return new Booking(
            s.id,
            s.version,
            s.listingId,
            s.guestId,
            s.range,
            s.total,
            s.status,
            s.holdExpiresAt,
            s.refund,
            // Stays stored before payments could fail have no such field.
            s.paymentFailure ?? null,
        );
    }

    get status(): BookingStatus {
        return this.#status;
    }

    get holdExpiresAt(): string | null {
        return this.#holdUntil;
    }

    /** Whether the stay still holds its dates: asked for, agreed or confirmed. */
    get isActive(): boolean {
        return this.#status === 'requested' || this.#status === 'awaiting_payment' || this.#status === 'confirmed';
    }

    get isAwaitingPayment(): boolean {
        return this.#status === 'awaiting_payment';
    }

    /** The host accepts the request; too late once the hold has expired. The stay now waits for the money. */
    accept(now: Date): void {
        this.#assertStatus('accept', 'requested');
        if (this.#isHoldExpired(now)) {
            throw conflict('hold_expired', 'The booking request has expired');
        }
        this.#finish('awaiting_payment');
        this.#recordPaymentDue();
    }

    /** The guest is charged: the stay is confirmed. False when the stay does not wait for a payment. */
    settlePayment(): boolean {
        if (this.#status !== 'awaiting_payment') {
            return false;
        }
        this.#status = 'confirmed';
        const event: BookingConfirmed = this.#facts('booking.confirmed');
        this.record(event);
        return true;
    }

    /** The guest could not be charged: the stay is over. False when the stay does not wait for a payment. */
    failPayment(reason: string): boolean {
        if (this.#status !== 'awaiting_payment') {
            return false;
        }
        this.#status = 'payment_failed';
        this.#paymentFailure = reason;
        const event: BookingPaymentFailed = { ...this.#facts('booking.payment_failed'), reason };
        this.record(event);
        return true;
    }

    /** The host declines the request. */
    reject(): void {
        this.#assertStatus('reject', 'requested');
        this.#finish('rejected');
        const event: BookingRejected = this.#facts('booking.rejected');
        this.record(event);
    }

    /**
     * A requested or confirmed stay is called off by the guest, by the host or by a sale of the
     * property. A confirmed stay is paid, so the cancellation policy decides what goes back to
     * the guest; a request was not paid yet, so nothing does.
     */
    cancel(by: CancelledBy, today: LocalDate): void {
        if (this.#status === 'awaiting_payment') {
            throw conflict('payment_in_progress', 'The stay is being paid for; try again in a moment');
        }
        this.#assertStatus('cancel', 'requested', 'confirmed');
        const paid = this.#status === 'confirmed' ? this.total : nothing(this.total.currency);
        this.#refund = refundFor({ paid, by, daysBeforeArrival: daysBetween(today, this.range.from) });
        this.#finish('cancelled');
        const event: BookingCancelled = { ...this.#facts('booking.cancelled'), by, refund: this.#refund };
        this.record(event);
    }

    /** Returns false when there is nothing to expire, so a sweep may call it blindly. */
    expire(now: Date): boolean {
        if (this.#status !== 'requested' || !this.#isHoldExpired(now)) {
            return false;
        }
        this.#finish('expired');
        const event: BookingExpired = this.#facts('booking.expired');
        this.record(event);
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
            refund: this.#refund,
            paymentFailure: this.#paymentFailure,
        };
    }

    #recordPaymentDue(): void {
        const event: BookingPaymentDue = { ...this.#facts('booking.payment_due'), amount: this.total };
        this.record(event);
    }

    #facts<TType extends string>(type: TType) {
        return {
            type,
            bookingId: this.id,
            listingId: this.listingId,
            guestId: this.guestId,
            range: this.range,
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
