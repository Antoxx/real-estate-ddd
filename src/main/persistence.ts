import { agencySchema, inMemoryAgencyPersistence, postgresAgencyPersistence } from '../modules/agency/index.ts';
import { bookingSchema, inMemoryBookingPersistence, postgresBookingPersistence } from '../modules/booking/index.ts';
import { dealSchema, inMemoryDealPersistence, postgresDealPersistence } from '../modules/deal/index.ts';
import { identitySchema, inMemoryIdentityPersistence, postgresIdentityPersistence } from '../modules/identity/index.ts';
import { inMemoryListingPersistence, listingSchema, postgresListingPersistence } from '../modules/listing/index.ts';
import { inMemoryPaymentPersistence, paymentSchema, postgresPaymentPersistence } from '../modules/payment/index.ts';
import { inMemoryPropertyPersistence, postgresPropertyPersistence, propertySchema } from '../modules/property/index.ts';
import type { UnitOfWork } from '../shared/application/ports.ts';
import { inMemoryOutbox } from '../shared/infra/events/in_memory_outbox.ts';
import { InMemoryDatabase } from '../shared/infra/persistence/in_memory.ts';
import { PostgresContext } from '../shared/infra/persistence/postgres/database.ts';
import { outboxSchema, postgresOutbox } from '../shared/infra/persistence/postgres/outbox.ts';
import type { ModuleSchema } from '../shared/infra/persistence/postgres/schema.ts';

/** The one place that knows which database the application runs on. */
export function inMemoryPersistence() {
    const db = new InMemoryDatabase();
    const uow: UnitOfWork = db;
    return {
        ...inMemoryIdentityPersistence(db),
        ...inMemoryPaymentPersistence(db),
        ...inMemoryPropertyPersistence(db),
        ...inMemoryAgencyPersistence(db),
        ...inMemoryListingPersistence(db),
        ...inMemoryBookingPersistence(db),
        ...inMemoryDealPersistence(db),
        outbox: inMemoryOutbox(db),
        uow,
        close: async () => {},
    };
}

export type Persistence = ReturnType<typeof inMemoryPersistence>;

/** What the whole application owns in PostgreSQL: one entry per module, each migrated on its own. */
export const postgresSchemas: readonly ModuleSchema[] = [
    identitySchema,
    paymentSchema,
    propertySchema,
    agencySchema,
    listingSchema,
    bookingSchema,
    dealSchema,
    outboxSchema,
];

/** Repositories of every module on one PostgreSQL connection, so one transaction can span modules. */
export function postgresPersistence(connectionString: string): Persistence {
    const pg = PostgresContext.connect(connectionString);
    return {
        ...postgresIdentityPersistence(pg),
        ...postgresPaymentPersistence(pg),
        ...postgresPropertyPersistence(pg),
        ...postgresAgencyPersistence(pg),
        ...postgresListingPersistence(pg),
        ...postgresBookingPersistence(pg),
        ...postgresDealPersistence(pg),
        outbox: postgresOutbox(pg),
        uow: pg,
        close: () => pg.close(),
    };
}
