import type { LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { Deal, DealTerms } from './deal.ts';

/**
 * Domain service. The rules of a deal that a single `Deal` cannot check: what terms follow from
 * the offer of a listing, and how the deals for one listing compete with each other.
 */

/** The offer of a listing as a deal sees it. Nothing is negotiated for a short-term offer. */
export type ListedOffer =
    | { type: 'sale'; price: Money }
    | { type: 'long_term_rent'; monthlyRent: Money; deposit: Money; minTermMonths: number }
    | { type: 'short_term_rent' };

export type LeaseRequest = { startDate: LocalDate; months: number };

/** The applicant takes the terms of the listing as they are; a lease adds its start and its term. */
export function termsFromOffer(offer: ListedOffer, lease?: LeaseRequest): { terms: DealTerms; minTermMonths?: number } {
    if (offer.type === 'short_term_rent') {
        throw conflict('listing_not_open', 'The listing is not open for a purchase or a lease');
    }
    if (offer.type === 'sale') {
        return { terms: { kind: 'purchase', price: offer.price } };
    }
    invariant(lease, 'lease_terms_required', 'A lease needs a start date and a term');
    return {
        terms: { kind: 'lease', monthlyRent: offer.monthlyRent, deposit: offer.deposit, ...lease },
        minTermMonths: offer.minTermMonths,
    };
}

/**
 * Signs the deal unless another deal for the same listing is being signed, signed or closed:
 * a listing can be taken only once, however many applications it has.
 */
export function signExclusively(deal: Deal, dealsOfListing: readonly Deal[], now: Date): void {
    if (dealsOfListing.some((rival) => rival.id !== deal.id && rival.isBinding)) {
        throw conflict('listing_taken', 'Another deal for this listing is already signed');
    }
    deal.sign(now);
}
