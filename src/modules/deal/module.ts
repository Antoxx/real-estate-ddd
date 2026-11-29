import type { Clock, EventPublisher, UnitOfWork } from '../../shared/application/ports.ts';
import type { ListingFacade } from '../listing/index.ts';
import { dealRouter } from './adapters/in/http/router.ts';
import { listingCatalog } from './adapters/out/listing_catalog.ts';
import { dealUseCases } from './application/index.ts';
import type { DealRepository, PaymentGateway } from './application/ports.ts';

export type DealModuleDeps = {
    deals: DealRepository;
    listing: ListingFacade;
    payments: PaymentGateway;
    events: EventPublisher;
    clock: Clock;
    uow: UnitOfWork;
};

/** Wires the context: ports and facades of other modules in, the router out. */
export function createDealModule({ listing, ...deps }: DealModuleDeps) {
    const useCases = dealUseCases({ ...deps, listings: listingCatalog(listing) });
    return { router: dealRouter(useCases) };
}
