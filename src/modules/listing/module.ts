import type { Clock, UnitOfWork } from '../../shared/application/ports.ts';
import type { AgencyFacade } from '../agency/index.ts';
import type { PropertyFacade } from '../property/index.ts';
import { listingRouter } from './adapters/in/http/router.ts';
import { propertyDirectory } from './adapters/out/property_directory.ts';
import { listingUseCases } from './application/index.ts';
import type { ListingRepository } from './application/ports.ts';
import type { ListingFacade } from './facade.ts';

export type ListingModuleDeps = {
    listings: ListingRepository;
    property: PropertyFacade;
    agency: AgencyFacade;
    clock: Clock;
    uow: UnitOfWork;
};

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createListingModule(deps: ListingModuleDeps) {
    const useCases = listingUseCases({
        listings: deps.listings,
        properties: propertyDirectory(deps.property),
        mandates: deps.agency,
        clock: deps.clock,
        uow: deps.uow,
    });
    const facade: ListingFacade = {
        findListing: async (id) => (await deps.listings.findById(id))?.toSnapshot() ?? null,
        listByProperty: useCases.listByProperty,
        canManage: useCases.canManageListing,
        suspend: async (id) => void (await useCases.changeListingStatus(null, id, 'suspend')),
        close: async (id) => void (await useCases.changeListingStatus(null, id, 'close')),
    };
    return { router: listingRouter(useCases), facade };
}
