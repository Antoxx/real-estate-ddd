import express, { type Express } from 'express';
import { createAgencyModule } from '../modules/agency/index.ts';
import { createBookingModule } from '../modules/booking/index.ts';
import { createDealModule } from '../modules/deal/index.ts';
import { createIdentityModule } from '../modules/identity/index.ts';
import { createListingModule } from '../modules/listing/index.ts';
import { createNotificationModule } from '../modules/notification/index.ts';
import { createPaymentModule, FakePaymentProvider, type PaymentProvider } from '../modules/payment/index.ts';
import { createPropertyModule } from '../modules/property/index.ts';
import type { Clock, Logger } from '../shared/application/ports.ts';
import { createEventBus } from '../shared/infra/events/event_bus.ts';
import { createOutboxRelay } from '../shared/infra/events/outbox_relay.ts';
import { FakeNotifier } from '../shared/infra/fake_notifier.ts';
import { apiDocsOf } from '../shared/infra/http/api.ts';
import { buildOpenApi } from '../shared/infra/http/openapi.ts';
import { opsRouter } from '../shared/infra/http/ops_router.ts';
import { actorMiddleware, errorHandler, requestLogMiddleware } from '../shared/infra/http/http.ts';
import { randomTokenMint } from '../shared/infra/security/random_token_mint.ts';
import { scryptPasswordHasher } from '../shared/infra/security/scrypt_password_hasher.ts';
import { systemClock } from '../shared/infra/system_clock.ts';
import type { Persistence } from './persistence.ts';

const DEFAULT_LEASE_SIGNING_TIMEOUT_MIN = 10;
const DEFAULT_SESSION_TTL_HOUR = 7 * 24;
/** 2^15 iterations: about a tenth of a second per password on ordinary hardware. */
const DEFAULT_PASSWORD_HASH_COST = 15;
const API_INFO = { title: 'real-estate-ddd', version: '0.1.0' };

export type AppOptions = {
    persistence: Persistence;
    holdTtlHour: number;
    logger: Logger;
    clock?: Clock;
    outboxRetryDelaySec?: number;
    outboxRetentionHour?: number;
    outboxLagAlertSec?: number;
    /** How long a login lasts. */
    sessionTtlHour?: number;
    /** The work factor of password hashing, as a power of two. Tests lower it to stay fast. */
    passwordHashCost?: number;
    /** Who moves the money. Without one nothing is moved: charges and refunds are only remembered. */
    paymentProvider?: PaymentProvider;
    /** The operator's token; without it the /ops routes do not exist. */
    opsToken?: string;
    leaseSigningTimeoutMin?: number;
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
    const fakePayments = new FakePaymentProvider();
    const notifier = new FakeNotifier();
    // One bus for the whole process: a module publishes its events here, others subscribe.
    const events = createEventBus({ outbox: persistence.outbox, clock });
    const outbox = createOutboxRelay({
        outbox: persistence.outbox,
        bus: events,
        uow,
        clock,
        logger: logger.with({ module: 'outbox' }),
        retryDelaySec: options.outboxRetryDelaySec,
        retentionHour: options.outboxRetentionHour,
        lagAlertSec: options.outboxLagAlertSec,
    });

    const identity = createIdentityModule({
        accounts: persistence.accounts,
        credentials: persistence.credentials,
        sessions: persistence.sessions,
        hasher: scryptPasswordHasher(options.passwordHashCost ?? DEFAULT_PASSWORD_HASH_COST),
        tokens: randomTokenMint,
        clock,
        uow,
        sessionTtlHour: options.sessionTtlHour ?? DEFAULT_SESSION_TTL_HOUR,
    });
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
    const payment = createPaymentModule({
        payers: persistence.payers,
        payments: persistence.payments,
        provider: options.paymentProvider ?? fakePayments,
    });
    const booking = createBookingModule({
        bookings: persistence.bookings,
        calendars: persistence.calendars,
        listing: listing.facade,
        payments: payment.facade,
        events,
        clock,
        uow,
        holdTtlHour,
        logger: logger.with({ module: 'booking' }),
    });
    const deal = createDealModule({
        deals: persistence.deals,
        listing: listing.facade,
        payments: payment.facade,
        events,
        clock,
        uow,
        leaseSigningTimeoutMin: options.leaseSigningTimeoutMin ?? DEFAULT_LEASE_SIGNING_TIMEOUT_MIN,
        logger: logger.with({ module: 'deal' }),
    });

    createNotificationModule({ notifier, listing: listing.facade, events });

    const app: Express = express();
    app.use(requestLogMiddleware(logger, clock));
    app.use(express.json());
    /**
     * Builds the search read model anew, in one unit of work so that nobody searches a half-built
     * one. The two halves belong to two contexts: listing rebuilds its cards and forgets the busy
     * dates, then booking announces every taken date again and listing hears them as it always does.
     */
    const rebuildSearch = () =>
        uow.run(async () => ({
            listings: await listing.rebuildSearchCards(),
            busyDates: await booking.republishTakenDates(),
        }));

    const routers = [identity, payment, property, agency, listing, booking, deal].map((module) => module.router);
    const operations = options.opsToken ? [opsRouter({ outbox, rebuildSearch }, options.opsToken)] : [];
    // Every route is declared with its description, so the document cannot name a route that
    // does not exist or miss one that does.
    const apiDocs = [...routers, ...operations].flatMap(apiDocsOf);
    const openApi = buildOpenApi(apiDocs, API_INFO);

    app.get('/openapi.json', (_req, res) => {
        res.json(openApi);
    });
    for (const router of operations) {
        app.use(router);
    }
    app.use(actorMiddleware(identity.facade));
    for (const router of routers) {
        app.use(router);
    }
    app.use(errorHandler(logger));

    return { app, payments: fakePayments, notifier, booking, deal, outbox, rebuildSearch, apiDocs, openApi };
}
