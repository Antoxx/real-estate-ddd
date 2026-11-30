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
import { bookingRouter } from './adapters/in/http/router.ts';
import { startHoldExpiry } from './adapters/in/scheduler/hold_expiry.ts';
import { listingCatalog } from './adapters/out/listing_catalog.ts';
import { bookingUseCases } from './application/index.ts';
import type { BookingRepository, CalendarRepository, PaymentGateway } from './application/ports.ts';
import { bookingEventHistories } from './domain/event_versions.ts';

export type BookingModuleDeps = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listing: ListingFacade;
    payments: PaymentGateway;
    events: EventPublisher & EventSubscriber & EventCatalog;
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
    logger: Logger;
};

/** Wires the context: ports, facades and events of other modules in, the router out. */
export function createBookingModule({ logger, events, listing, ...deps }: BookingModuleDeps) {
    const useCases = bookingUseCases({ ...deps, events, listings: listingCatalog(listing) });
    events.declare(bookingEventHistories);
    subscribeToDealEvents(events, useCases, logger);
    subscribeToBookingEvents(events, useCases);
    return {
        router: bookingRouter(useCases),
        expireStaleHolds: useCases.expireStaleHolds,
        republishTakenDates: useCases.republishTakenDates,
        startHoldExpiry: (intervalSec: number) => startHoldExpiry(useCases, intervalSec, logger),
    };
}
