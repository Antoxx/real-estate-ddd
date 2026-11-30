declare const brand: unique symbol;

/** A branded string: an AccountId is not assignable to a ListingId. */
export type Id<T extends string> = string & { readonly [brand]: T };

/** A new random id. */
export const newId = <T extends string>(): Id<T> => globalThis.crypto.randomUUID() as Id<T>;
/** Marks an external string as an id of the given kind. No validation happens here. */
export const asId = <T extends string>(value: string): Id<T> => value as Id<T>;

export type AccountId = Id<'Account'>;
export type SessionId = Id<'Session'>;
export type AgencyId = Id<'Agency'>;
export type MandateId = Id<'Mandate'>;
export type PropertyId = Id<'Property'>;
export type ListingId = Id<'Listing'>;
export type BookingId = Id<'Booking'>;
export type DealId = Id<'Deal'>;
export type PaymentId = Id<'Payment'>;
