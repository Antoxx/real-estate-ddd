import express, { type Express } from 'express';
import { createAgencyModule } from '../modules/agency/index.ts';
import { createBookingModule } from '../modules/booking/index.ts';
import { createDealModule } from '../modules/deal/index.ts';
import { createIdentityModule } from '../modules/identity/index.ts';
import { createListingModule } from '../modules/listing/index.ts';
import { createPropertyModule } from '../modules/property/index.ts';
import type { Clock, Logger } from '../shared/application/ports.ts';
import { createInProcessEventBus } from '../shared/infra/events/in_process_event_bus.ts';
import { FakePaymentGateway } from '../shared/infra/fake_payment_gateway.ts';
import { actorMiddleware, errorHandler, requestLogMiddleware } from '../shared/infra/http/http.ts';
import { systemClock } from '../shared/infra/system_clock.ts';
import type { Persistence } from './persistence.ts';

export type AppOptions = {
    persistence: Persistence;
    holdTtlHour: number;
    logger: Logger;
    clock?: Clock;
};

/**
 * The composition root: the only place where adapters meet ports and modules meet each other.
 * The order of the modules is the dependency graph: each one receives the facades it needs.
 * Reactions across modules go through the event bus, so the cause does not know who reacts.
 */
export function buildApp(options: AppOptions) {
    const { persistence, holdTtlHour, logger } = options;
    const { uow } = persistence;
    const clock = options.clock ?? systemClock;
    const payments = new FakePaymentGateway();
    // One bus for the whole process: a module publishes its events here, others subscribe.
    const events = createInProcessEventBus();

    const identity = createIdentityModule({ accounts: persistence.accounts });
    const property = createPropertyModule({ properties: persistence.properties, events });
    const agency = createAgencyModule({
        agencies: persistence.agencies,
        mandates: persistence.mandates,
        property: property.facade,
        clock,
    });
    const listing = createListingModule({
        listings: persistence.listings,
        listingSearch: persistence.listingSearch,
        property: property.facade,
        agency: agency.facade,
        events,
        clock,
        uow,
    });
    const booking = createBookingModule({
        bookings: persistence.bookings,
        calendars: persistence.calendars,
        listing: listing.facade,
        payments,
        events,
        clock,
        uow,
        holdTtlHour,
        logger: logger.with({ module: 'booking' }),
    });
    const deal = createDealModule({
        deals: persistence.deals,
        listing: listing.facade,
        payments,
        events,
        clock,
        uow,
    });

    const app: Express = express();
    app.use(requestLogMiddleware(logger, clock));
    app.use(express.json());
    app.use(actorMiddleware(identity.facade));
    for (const module of [identity, property, agency, listing, booking, deal]) {
        app.use(module.router);
    }
    app.use(errorHandler(logger));

    return { app, payments, booking };
}
