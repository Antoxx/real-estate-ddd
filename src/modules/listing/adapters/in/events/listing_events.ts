import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { ListingUseCases } from '../../../application/index.ts';
import type { ListingClosed, ListingPublished, ListingSuspended } from '../../../events.ts';

/** The module listens to its own events to keep the search read model up to date. */
export function subscribeToListingEvents(events: EventSubscriber, useCases: ListingUseCases): void {
    events.subscribe<ListingPublished>('listing.published', (event) => useCases.showInSearch(event.listingId));
    events.subscribe<ListingSuspended>('listing.suspended', (event) => useCases.hideFromSearch(event.listingId));
    events.subscribe<ListingClosed>('listing.closed', (event) => useCases.hideFromSearch(event.listingId));
}
