import type {
    Clock,
    EventCatalog,
    EventPublisher,
    EventSubscriber,
    Logger,
    UnitOfWork,
} from '../../shared/application/ports.ts';
import type { ListingFacade } from '../listing/index.ts';
import { subscribeToBookingEvents } from './adapters/in/events/booking_events.ts';
import { subscribeToDealEvents } from './adapters/in/events/deal_events.ts';
import { dealRouter } from './adapters/in/http/router.ts';
import { startSigningTimeout } from './adapters/in/scheduler/signing_timeout.ts';
import { listingCatalog } from './adapters/out/listing_catalog.ts';
import { dealUseCases } from './application/index.ts';
import type { DealRepository, PaymentGateway } from './application/ports.ts';
import { dealEventHistories } from './domain/event_versions.ts';

export type DealModuleDeps = {
    deals: DealRepository;
    listing: ListingFacade;
    payments: PaymentGateway;
    events: EventPublisher & EventSubscriber & EventCatalog;
    clock: Clock;
    uow: UnitOfWork;
    leaseSigningTimeoutMin: number;
    logger: Logger;
};

/** Wires the context: ports, facades and events of other modules in, the router out. */
export function createDealModule({ listing, logger, ...deps }: DealModuleDeps) {
    const useCases = dealUseCases({ ...deps, listings: listingCatalog(listing) });
    deps.events.declare(dealEventHistories);
    subscribeToBookingEvents(deps.events, useCases);
    subscribeToDealEvents(deps.events, useCases);
    return {
        router: dealRouter(useCases),
        giveUpStuckSignings: useCases.giveUpStuckSignings,
        startSigningTimeout: (intervalSec: number) => startSigningTimeout(useCases, intervalSec, logger),
    };
}
