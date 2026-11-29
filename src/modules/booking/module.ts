import type { Clock, Logger, UnitOfWork } from '../../shared/application/ports.ts';
import type { ListingFacade } from '../listing/index.ts';
import { bookingRouter } from './adapters/in/http/router.ts';
import { startHoldExpiry } from './adapters/in/scheduler/hold_expiry.ts';
import { listingCatalog } from './adapters/out/listing_catalog.ts';
import { bookingUseCases } from './application/index.ts';
import type { BookingRepository, CalendarRepository, PaymentGateway } from './application/ports.ts';
import type { BookingFacade } from './facade.ts';

export type BookingModuleDeps = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listing: ListingFacade;
    payments: PaymentGateway;
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
    logger: Logger;
};

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createBookingModule({ logger, ...deps }: BookingModuleDeps) {
    const useCases = bookingUseCases({ ...deps, listings: listingCatalog(deps.listing) });
    const facade: BookingFacade = {
        blockDates: useCases.blockDates,
        cancelFutureBookings: useCases.cancelFutureBookings,
    };
    return {
        router: bookingRouter(useCases),
        facade,
        expireStaleHolds: useCases.expireStaleHolds,
        startHoldExpiry: (intervalSec: number) => startHoldExpiry(useCases, intervalSec, logger),
    };
}
