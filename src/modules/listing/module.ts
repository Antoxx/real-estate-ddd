import type { Clock, EventPublisher, EventSubscriber, UnitOfWork } from '../../shared/application/ports.ts';
import type { AgencyFacade } from '../agency/index.ts';
import type { PropertyFacade } from '../property/index.ts';
import { subscribeToBookingEvents } from './adapters/in/events/booking_events.ts';
import { subscribeToDealEvents } from './adapters/in/events/deal_events.ts';
import { subscribeToListingEvents } from './adapters/in/events/listing_events.ts';
import { listingRouter } from './adapters/in/http/router.ts';
import { propertyDirectory } from './adapters/out/property_directory.ts';
import { listingUseCases } from './application/index.ts';
import type { ListingRepository, ListingSearchIndex } from './application/ports.ts';
import type { ListingFacade } from './facade.ts';

export type ListingModuleDeps = {
    listings: ListingRepository;
    listingSearch: ListingSearchIndex;
    property: PropertyFacade;
    agency: AgencyFacade;
    events: EventPublisher & EventSubscriber;
    clock: Clock;
    uow: UnitOfWork;
};

/** Wires the context: ports, facades and events of other modules in, router and facade out. */
export function createListingModule(deps: ListingModuleDeps) {
    const useCases = listingUseCases({
        listings: deps.listings,
        search: deps.listingSearch,
        properties: propertyDirectory(deps.property),
        representation: deps.agency,
        events: deps.events,
        clock: deps.clock,
        uow: deps.uow,
    });
    subscribeToDealEvents(deps.events, useCases);
    subscribeToListingEvents(deps.events, useCases);
    subscribeToBookingEvents(deps.events, useCases);
    const facade: ListingFacade = {
        findListing: async (id) => (await deps.listings.findById(id))?.toSnapshot() ?? null,
        listByProperty: useCases.listByProperty,
        canManage: useCases.canManageListing,
    };
    return { router: listingRouter(useCases), facade, rebuildSearchCards: useCases.rebuildSearchCards };
}
