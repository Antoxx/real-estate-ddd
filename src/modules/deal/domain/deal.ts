import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { addMonths, localDate, type DateRange, type LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type DealId, type ListingId, type PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { DealClosed, DealSigned, LeaseDatesNotNeeded, LeaseSigningFailed, LeaseSigningStarted } from './events.ts';

export type DealTerms =
    | { kind: 'purchase'; price: Money }
    | { kind: 'lease'; monthlyRent: Money; deposit: Money; startDate: LocalDate; months: number };

export type DealStatus = 'applied' | 'terms_agreed' | 'signing' | 'signed' | 'closed' | 'rejected' | 'cancelled';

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
} & Snapshot<DealId>;

/**
 * A purchase or a long-term lease, from the application to the handover.
 * applied -> terms_agreed -> signed -> closed; before signing either side may walk away.
 *
 * A lease is signed in two steps: terms_agreed -> signing -> signed. While it is `signing`, the
 * booking context reserves the dates of the term; a refusal or a silence takes the deal back to
 * terms_agreed.
 */
export class Deal extends AggregateRoot<DealId> {
    #status: DealStatus;

    #signingStartedAt: string | null;

    #signingFailure: string | null;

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
    ) {
        super(id, version);
        this.#status = status;
        this.#signingStartedAt = signingStartedAt;
        this.#signingFailure = signingFailure;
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
        );
    }

    get status(): DealStatus {
        return this.#status;
    }

    get signingFailure(): string | null {
        return this.#signingFailure;
    }

    /**
     * A deal that is being signed, signed or closed takes the listing: no other deal for it may
     * be signed. A lease takes it as soon as its signing starts, not when the dates are confirmed.
     */
    get isBinding(): boolean {
        return this.#status === 'signing' || this.#status === 'signed' || this.#status === 'closed';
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
        this.#signingStartedAt = now.toISOString();
        this.#signingFailure = null;
        const event: LeaseSigningStarted = { ...this.#facts('deal.lease_signing_started'), lease };
        this.record(event);
    }

    /**
     * The dates of the lease are reserved. A deal that waits for them becomes signed. A deal that
     * is already signed ignores a repeated answer. A deal that gave the signing up says the dates
     * are not needed, so that the reservation is released.
     */
    confirmSigning(): void {
        if (this.#status === 'signing') {
            this.#status = 'signed';
            this.#signingStartedAt = null;
            this.#recordSigned();
        } else if (this.#status !== 'signed' && this.#status !== 'closed') {
            const event: LeaseDatesNotNeeded = this.#facts('deal.lease_dates_not_needed');
            this.record(event);
        }
    }

    /**
     * The signing did not go through: the deal is back to agreed terms and may be signed again.
     * Returns false when the deal does not wait, so a repeated answer changes nothing.
     */
    abortSigning(reason: string): boolean {
        if (this.#status !== 'signing') {
            return false;
        }
        this.#status = 'terms_agreed';
        this.#signingStartedAt = null;
        this.#signingFailure = reason;
        const event: LeaseSigningFailed = { ...this.#facts('deal.lease_signing_failed'), reason };
        this.record(event);
        return true;
    }

    /** Whether the deal has been waiting for its dates since before `deadline`. */
    hasWaitedSince(deadline: Date): boolean {
        return this.#signingStartedAt !== null && this.#signingStartedAt <= deadline.toISOString();
    }

    /** The owner's side confirms the payment and the handover. */
    close(today: LocalDate): void {
        this.#move('close', ['signed'], 'closed');
        const event: DealClosed = { ...this.#facts('deal.closed'), kind: this.terms.kind, closedOn: today };
        this.record(event);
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
        };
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
