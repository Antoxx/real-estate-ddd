import type { Clock, UnitOfWork } from '../../shared/application/ports.ts';
import type { BookingFacade } from '../booking/index.ts';
import type { ListingFacade } from '../listing/index.ts';
import type { PropertyFacade } from '../property/index.ts';
import { dealRouter } from './adapters/in/http/router.ts';
import { listingCatalog, propertyRegistry, shortTermCalendar } from './adapters/out/gateways.ts';
import { dealUseCases } from './application/index.ts';
import type { DealRepository, PaymentGateway } from './application/ports.ts';

export type DealModuleDeps = {
    deals: DealRepository;
    listing: ListingFacade;
    booking: BookingFacade;
    property: PropertyFacade;
    payments: PaymentGateway;
    clock: Clock;
    uow: UnitOfWork;
};

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createDealModule(deps: DealModuleDeps) {
    const useCases = dealUseCases({
        deals: deps.deals,
        listings: listingCatalog(deps.listing),
        calendar: shortTermCalendar(deps.booking),
        properties: propertyRegistry(deps.property),
        payments: deps.payments,
        clock: deps.clock,
        uow: deps.uow,
    });
    return { router: dealRouter(useCases) };
}
