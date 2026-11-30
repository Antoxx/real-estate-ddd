import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { addMonths, localDate, type DateRange, type LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type DealId, type ListingId, type PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type {
    DealClosed,
    DealClosingFailed,
    DealPaymentDue,
    DealSigned,
    LeaseDatesNotNeeded,
    LeaseSigningFailed,
    LeaseSigningStarted,
} from './events.ts';
import { reservationRef } from './reservation_ref.ts';

export type DealTerms =
    | { kind: 'purchase'; price: Money }
    | { kind: 'lease'; monthlyRent: Money; deposit: Money; startDate: LocalDate; months: number };

export type DealStatus =
    'applied' | 'terms_agreed' | 'signing' | 'signed' | 'closing' | 'closed' | 'rejected' | 'cancelled';

export type DealSnapshot = {
    listingId: ListingId;
    propertyId: PropertyId;
    applicantId: AccountId;
    terms: DealTerms;
    status: DealStatus;
    /** ISO timestamp of the moment a lease started to wait for its dates; null when it does not wait. */
    signingStartedAt: string | null;
    /** Why the last attempt to sign a lease failed; null when none has failed. */
    signingFailure: string | null;
    /** How many times the signing of a lease has been started; names the current attempt. */
    signingAttempt: number;
    /** Why the last attempt to close failed: the applicant could not be charged. Null when none has failed. */
    closingFailure: string | null;
} & Snapshot<DealId>;

/**
 * A purchase or a long-term lease, from the application to the handover.
 * applied -> terms_agreed -> signed -> closed; before signing either side may walk away.
 *
 * A lease is signed in two steps: terms_agreed -> signing -> signed. While it is `signing`, the
 * booking context reserves the dates of the term; a refusal or a silence takes the deal back to
 * terms_agreed.
 *
 * A deal is closed in two steps as well: signed -> closing -> closed. While it is `closing`, the
 * applicant is being charged; a refusal takes the deal back to signed.
 */
export class Deal extends AggregateRoot<DealId> {
    #status: DealStatus;

    #signingStartedAt: string | null;

    #signingFailure: string | null;

    #signingAttempt: number;

    #closingFailure: string | null;

    private constructor(
        id: DealId,
        version: number,
        readonly listingId: ListingId,
        readonly propertyId: PropertyId,
        readonly applicantId: AccountId,
        readonly terms: DealTerms,
        status: DealStatus,
        signingStartedAt: string | null = null,
        signingFailure: string | null = null,
        signingAttempt = 0,
        closingFailure: string | null = null,
    ) {
        super(id, version);
        this.#status = status;
        this.#signingStartedAt = signingStartedAt;
        this.#signingFailure = signingFailure;
        this.#signingAttempt = signingAttempt;
        this.#closingFailure = closingFailure;
    }

    /** Starts a deal from an application; a lease must start today or later and last the minimal term. */
    static open(input: {
        listingId: ListingId;
        propertyId: PropertyId;
        applicantId: AccountId;
        terms: DealTerms;
        minTermMonths?: number;
        today: LocalDate;
    }): Deal {
        const { terms } = input;
        if (terms.kind === 'lease') {
            invariant(localDate(terms.startDate) >= input.today, 'invalid_lease', 'A lease cannot start in the past');
            invariant(
                Number.isInteger(terms.months) && terms.months >= (input.minTermMonths ?? 1),
                'lease_too_short',
                `The minimal lease term is ${input.minTermMonths ?? 1} month(s)`,
            );
        }
        return new Deal(newId(), 0, input.listingId, input.propertyId, input.applicantId, terms, 'applied');
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: DealSnapshot): Deal {
        return new Deal(
            s.id,
            s.version,
            s.listingId,
            s.propertyId,
            s.applicantId,
            s.terms,
            s.status,
            s.signingStartedAt,
            s.signingFailure,
            s.signingAttempt,
            s.closingFailure,
        );
    }

    get status(): DealStatus {
        return this.#status;
    }

    get signingFailure(): string | null {
        return this.#signingFailure;
    }

    /**
     * A deal that is being signed, signed, being closed or closed takes the listing: no other deal
     * for it may be signed. A lease takes it as soon as its signing starts, not when the dates are
     * confirmed.
     */
    get isBinding(): boolean {
        return this.#isSigned || this.#status === 'signing';
    }

    /** The owner's side accepts the application. */
    agreeTerms(): void {
        this.#move('agree on', ['applied'], 'terms_agreed');
    }

    /**
     * The applicant signs the agreed terms. A purchase is signed at once. A lease starts to wait
     * for the dates of its term to be reserved; `confirmSigning` or `abortSigning` ends the wait.
     */
    sign(now: Date): void {
        const lease = this.leaseRange;
        if (!lease) {
            this.#move('sign', ['terms_agreed'], 'signed');
            this.#recordSigned();
            return;
        }
        this.#move('sign', ['terms_agreed'], 'signing');
        this.#signingAttempt += 1;
        this.#signingStartedAt = now.toISOString();
        this.#signingFailure = null;
        const event: LeaseSigningStarted = {
            ...this.#facts('deal.lease_signing_started'),
            lease,
            reservationRef: reservationRef(this.id, this.#signingAttempt),
        };
        this.record(event);
    }

    /**
     * The dates of the lease are reserved for the given attempt.
     *
     * The current attempt, still waiting: the deal becomes signed. The current attempt, already
     * signed: a repeated answer, ignored. Anything else is a reservation nobody waits for: the
     * attempt was given up, or a newer one has started. The deal says so, and the dates are released.
     */
    confirmSigning(attempt: number): void {
        const isCurrent = attempt === this.#signingAttempt;
        if (isCurrent && this.#status === 'signing') {
            this.#status = 'signed';
            this.#signingStartedAt = null;
            this.#recordSigned();
        } else if (!isCurrent || !this.#isSigned) {
            const event: LeaseDatesNotNeeded = {
                ...this.#facts('deal.lease_dates_not_needed'),
                reservationRef: reservationRef(this.id, attempt),
            };
            this.record(event);
        }
    }

    /**
     * The signing did not go through: the deal is back to agreed terms and may be signed again.
     * `attempt` is the attempt the refusal is about; without it the current one is given up.
     * Returns false when the deal does not wait for that attempt, so a repeated or a late answer
     * changes nothing.
     */
    abortSigning(reason: string, attempt = this.#signingAttempt): boolean {
        if (this.#status !== 'signing' || attempt !== this.#signingAttempt) {
            return false;
        }
        this.#status = 'terms_agreed';
        this.#signingStartedAt = null;
        this.#signingFailure = reason;
        const event: LeaseSigningFailed = {
            ...this.#facts('deal.lease_signing_failed'),
            reason,
            reservationRef: reservationRef(this.id, attempt),
        };
        this.record(event);
        return true;
    }

    /** Whether the deal has been waiting for its dates since before `deadline`. */
    hasWaitedSince(deadline: Date): boolean {
        return this.#signingStartedAt !== null && this.#signingStartedAt <= deadline.toISOString();
    }

    /**
     * The owner's side confirms the handover. The deal starts to wait for the applicant's payment;
     * `settleClosing` or `failClosing` ends the wait.
     */
    startClosing(): void {
        this.#move('close', ['signed'], 'closing');
        this.#closingFailure = null;
        const event: DealPaymentDue = { ...this.#facts('deal.payment_due'), amount: this.amountDue };
        this.record(event);
    }

    /** The applicant is charged: the deal is closed. False when the deal does not wait for a payment. */
    settleClosing(today: LocalDate): boolean {
        if (this.#status !== 'closing') {
            return false;
        }
        this.#status = 'closed';
        const event: DealClosed = { ...this.#facts('deal.closed'), kind: this.terms.kind, closedOn: today };
        this.record(event);
        return true;
    }

    /**
     * The applicant could not be charged: the deal is signed as before and may be closed again.
     * False when the deal does not wait for a payment.
     */
    failClosing(reason: string): boolean {
        if (this.#status !== 'closing') {
            return false;
        }
        this.#status = 'signed';
        this.#closingFailure = reason;
        const event: DealClosingFailed = { ...this.#facts('deal.closing_failed'), reason };
        this.record(event);
        return true;
    }

    /** `by` decides how the deal ends: the applicant cancels, the owner's side rejects. */
    withdraw(by: 'applicant' | 'owner'): void {
        this.#move('withdraw from', ['applied', 'terms_agreed'], by === 'applicant' ? 'cancelled' : 'rejected');
    }

    /** What the applicant pays when the deal closes: the price, or the deposit of a lease. */
    get amountDue(): Money {
        return this.terms.kind === 'purchase' ? this.terms.price : this.terms.deposit;
    }

    /** The days a lease occupies; null for a purchase. */
    get leaseRange(): DateRange | null {
        if (this.terms.kind !== 'lease') {
            return null;
        }
        return { from: this.terms.startDate, to: addMonths(this.terms.startDate, this.terms.months) };
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): DealSnapshot {
        return {
            id: this.id,
            version: this.version,
            listingId: this.listingId,
            propertyId: this.propertyId,
            applicantId: this.applicantId,
            terms: this.terms,
            status: this.#status,
            signingStartedAt: this.#signingStartedAt,
            signingFailure: this.#signingFailure,
            signingAttempt: this.#signingAttempt,
            closingFailure: this.#closingFailure,
        };
    }

    get #isSigned(): boolean {
        return this.#status === 'signed' || this.#status === 'closing' || this.#status === 'closed';
    }

    #recordSigned(): void {
        const event: DealSigned = { ...this.#facts('deal.signed'), lease: this.leaseRange };
        this.record(event);
    }

    #facts<TType extends string>(type: TType) {
        return {
            type,
            dealId: this.id,
            listingId: this.listingId,
            propertyId: this.propertyId,
            applicantId: this.applicantId,
        };
    }

    #move(action: string, from: DealStatus[], to: DealStatus): void {
        if (!from.includes(this.#status)) {
            throw conflict('invalid_deal_status', `Cannot ${action} a ${this.#status} deal`);
        }
        this.#status = to;
    }
}
