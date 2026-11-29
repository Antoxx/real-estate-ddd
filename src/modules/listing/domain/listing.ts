import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type ListingId, type PropertyId } from '../../../shared/kernel/ids.ts';
import type { PropertyKind } from '../../../shared/kernel/published_language.ts';
import type { ListingClosed, ListingPublished, ListingSuspended } from './events.ts';
import { isOfferAllowed, validOffer, type Offer } from './offer.ts';

export type ListingStatus = 'draft' | 'published' | 'suspended' | 'closed';
export type ListingAction = 'publish' | 'suspend' | 'close';

export type ListingSnapshot = {
    propertyId: PropertyId;
    propertyKind: PropertyKind;
    publishedBy: AccountId;
    offer: Offer;
    status: ListingStatus;
} & Snapshot<ListingId>;

type ListingEvent = ListingPublished | ListingSuspended | ListingClosed;

const TRANSITIONS: Record<ListingAction, { from: ListingStatus[]; to: ListingStatus; event: ListingEvent['type'] }> = {
    publish: { from: ['draft', 'suspended'], to: 'published', event: 'listing.published' },
    suspend: { from: ['published'], to: 'suspended', event: 'listing.suspended' },
    close: { from: ['draft', 'published', 'suspended'], to: 'closed', event: 'listing.closed' },
};

/** One offer for one property. A property may be on sale and for rent at once: that is two listings. */
export class Listing extends AggregateRoot<ListingId> {
    #status: ListingStatus;

    private constructor(
        id: ListingId,
        version: number,
        readonly propertyId: PropertyId,
        readonly propertyKind: PropertyKind,
        readonly publishedBy: AccountId,
        readonly offer: Offer,
        status: ListingStatus,
    ) {
        super(id, version);
        this.#status = status;
    }

    /** Creates a draft; refuses an offer type the kind of property does not allow. */
    static create(input: {
        propertyId: PropertyId;
        propertyKind: PropertyKind;
        publishedBy: AccountId;
        offer: Offer;
    }): Listing {
        invariant(
            isOfferAllowed(input.propertyKind, input.offer.type),
            'offer_not_allowed',
            `A ${input.propertyKind} cannot be offered as ${input.offer.type}`,
        );
        return new Listing(
            newId(),
            0,
            input.propertyId,
            input.propertyKind,
            input.publishedBy,
            validOffer(input.offer),
            'draft',
        );
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: ListingSnapshot): Listing {
        return new Listing(s.id, s.version, s.propertyId, s.propertyKind, s.publishedBy, s.offer, s.status);
    }

    get status(): ListingStatus {
        return this.#status;
    }

    /** Every listing that is not closed counts against "one listing of each offer type per property". */
    get isActive(): boolean {
        return this.#status !== 'closed';
    }

    /** Publishes, suspends or closes the listing if its current status allows it. */
    apply(action: ListingAction): void {
        const transition = TRANSITIONS[action];
        if (!transition.from.includes(this.#status)) {
            throw conflict('invalid_listing_status', `Cannot ${action} a ${this.#status} listing`);
        }
        this.#status = transition.to;
        const event: ListingEvent = { type: transition.event, listingId: this.id, propertyId: this.propertyId };
        this.record(event);
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): ListingSnapshot {
        return {
            id: this.id,
            version: this.version,
            propertyId: this.propertyId,
            propertyKind: this.propertyKind,
            publishedBy: this.publishedBy,
            offer: this.offer,
            status: this.#status,
        };
    }
}
