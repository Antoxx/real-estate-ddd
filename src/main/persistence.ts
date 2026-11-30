import { inMemoryAgencyPersistence, postgresAgencyPersistence } from '../modules/agency/index.ts';
import { inMemoryBookingPersistence, postgresBookingPersistence } from '../modules/booking/index.ts';
import { inMemoryDealPersistence, postgresDealPersistence } from '../modules/deal/index.ts';
import { inMemoryIdentityPersistence, postgresIdentityPersistence } from '../modules/identity/index.ts';
import { inMemoryListingPersistence, postgresListingPersistence } from '../modules/listing/index.ts';
import { inMemoryPropertyPersistence, postgresPropertyPersistence } from '../modules/property/index.ts';
import type { UnitOfWork } from '../shared/application/ports.ts';
import { inMemoryOutbox } from '../shared/infra/events/in_memory_outbox.ts';
import { InMemoryDatabase } from '../shared/infra/persistence/in_memory.ts';
import { PostgresContext } from '../shared/infra/persistence/postgres/database.ts';
import { postgresOutbox } from '../shared/infra/persistence/postgres/outbox.ts';

/** The one place that knows which database the application runs on. */
export function inMemoryPersistence() {
    const db = new InMemoryDatabase();
    const uow: UnitOfWork = db;
    return {
        ...inMemoryIdentityPersistence(db),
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

/** Repositories of every module on one PostgreSQL connection, so one transaction can span modules. */
export function postgresPersistence(connectionString: string): Persistence {
    const pg = PostgresContext.connect(connectionString);
    return {
        ...postgresIdentityPersistence(pg),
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
