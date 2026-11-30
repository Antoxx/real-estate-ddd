import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { addMonths, localDate, type DateRange, type LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type DealId, type ListingId, type PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { DealClosed, DealSigned } from './events.ts';

export type DealTerms =
    | { kind: 'purchase'; price: Money }
    | { kind: 'lease'; monthlyRent: Money; deposit: Money; startDate: LocalDate; months: number };

export type DealStatus = 'applied' | 'terms_agreed' | 'signed' | 'closed' | 'rejected' | 'cancelled';

export type DealSnapshot = {
    listingId: ListingId;
    propertyId: PropertyId;
    applicantId: AccountId;
    terms: DealTerms;
    status: DealStatus;
} & Snapshot<DealId>;

/**
 * A purchase or a long-term lease, from the application to the handover.
 * applied -> terms_agreed -> signed -> closed; before signing either side may walk away.
 */
export class Deal extends AggregateRoot<DealId> {
    #status: DealStatus;

    private constructor(
        id: DealId,
        version: number,
        readonly listingId: ListingId,
        readonly propertyId: PropertyId,
        readonly applicantId: AccountId,
        readonly terms: DealTerms,
        status: DealStatus,
    ) {
        super(id, version);
        this.#status = status;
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
        return new Deal(s.id, s.version, s.listingId, s.propertyId, s.applicantId, s.terms, s.status);
    }

    get status(): DealStatus {
        return this.#status;
    }

    /** A signed or closed deal takes the listing: no other deal for it may be signed. */
    get isBinding(): boolean {
        return this.#status === 'signed' || this.#status === 'closed';
    }

    /** The owner's side accepts the application. */
    agreeTerms(): void {
        this.#move('agree on', ['applied'], 'terms_agreed');
    }

    /** The applicant signs the agreed terms. */
    sign(): void {
        this.#move('sign', ['terms_agreed'], 'signed');
        const event: DealSigned = {
            type: 'deal.signed',
            dealId: this.id,
            listingId: this.listingId,
            propertyId: this.propertyId,
            applicantId: this.applicantId,
            lease: this.leaseRange,
        };
        this.record(event);
    }

    /** The owner's side confirms the payment and the handover. */
    close(today: LocalDate): void {
        this.#move('close', ['signed'], 'closed');
        const event: DealClosed = {
            type: 'deal.closed',
            dealId: this.id,
            listingId: this.listingId,
            propertyId: this.propertyId,
            kind: this.terms.kind,
            applicantId: this.applicantId,
            closedOn: today,
        };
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
        };
    }

    #move(action: string, from: DealStatus[], to: DealStatus): void {
        if (!from.includes(this.#status)) {
            throw conflict('invalid_deal_status', `Cannot ${action} a ${this.#status} deal`);
        }
        this.#status = to;
    }
}
