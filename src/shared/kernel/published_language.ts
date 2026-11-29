/** Terms every context understands the same way. Keep this file small. */

export const PROPERTY_KINDS = ['apartment', 'house', 'land', 'garage', 'commercial'] as const;
export type PropertyKind = (typeof PROPERTY_KINDS)[number];

export const OFFER_TYPES = ['sale', 'long_term_rent', 'short_term_rent'] as const;
export type OfferType = (typeof OFFER_TYPES)[number];
