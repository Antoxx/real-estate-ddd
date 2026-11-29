import { invariant } from '../../../shared/kernel/errors.ts';
import { money, type Money } from '../../../shared/kernel/money.ts';
import type { OfferType, PropertyKind } from '../../../shared/kernel/published_language.ts';

export type BookingMode = 'instant' | 'request';

/** What the listing offers: the kind of deal and its commercial terms. */
export type Offer =
    | { type: 'sale'; price: Money }
    | { type: 'long_term_rent'; monthlyRent: Money; deposit: Money; minTermMonths: number }
    | { type: 'short_term_rent'; nightlyRate: Money; minNights: number; bookingMode: BookingMode };

/** Which deals make sense for which kind of real estate. Nobody rents land by the night. */
const ALLOWED: Record<PropertyKind, readonly OfferType[]> = {
    apartment: ['sale', 'long_term_rent', 'short_term_rent'],
    house: ['sale', 'long_term_rent', 'short_term_rent'],
    land: ['sale', 'long_term_rent'],
    garage: ['sale', 'long_term_rent'],
    commercial: ['sale', 'long_term_rent'],
};

/** Whether this kind of real estate can be offered for this kind of deal. */
export const isOfferAllowed = (kind: PropertyKind, type: OfferType): boolean => ALLOWED[kind].includes(type);

/** The amount a search filters by: the price, the monthly rent or the nightly rate. */
export function headlinePrice(offer: Offer): Money {
    if (offer.type === 'sale') {
        return offer.price;
    }
    if (offer.type === 'long_term_rent') {
        return offer.monthlyRent;
    }
    return offer.nightlyRate;
}

/** Checks the commercial terms of an offer and returns it. */
export function validOffer(offer: Offer): Offer {
    const price = headlinePrice(offer);
    money(price.amount, price.currency);
    invariant(price.amount > 0, 'invalid_offer', 'The price must be positive');
    if (offer.type === 'long_term_rent') {
        money(offer.deposit.amount, offer.deposit.currency);
        invariant(
            Number.isInteger(offer.minTermMonths) && offer.minTermMonths >= 1,
            'invalid_offer',
            'The minimal term is at least one month',
        );
    }
    if (offer.type === 'short_term_rent') {
        invariant(
            Number.isInteger(offer.minNights) && offer.minNights >= 1,
            'invalid_offer',
            'The minimal stay is at least one night',
        );
    }
    return offer;
}
