import type { ListingId, PropertyId } from '../../../shared/kernel/ids.ts';

type ListingEvent<TType extends string> = {
    readonly type: TType;
    readonly listingId: ListingId;
    readonly propertyId: PropertyId;
};

/** The listing became visible to everyone: published for the first time or resumed. */
export type ListingPublished = ListingEvent<'listing.published'>;

/** The listing is off the market for a while; it may be published again. */
export type ListingSuspended = ListingEvent<'listing.suspended'>;

/** The listing is over for good. */
export type ListingClosed = ListingEvent<'listing.closed'>;
