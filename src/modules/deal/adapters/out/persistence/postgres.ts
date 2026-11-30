import { sql } from 'kysely';
import { conflict } from '../../../../../shared/kernel/errors.ts';
import { isUniqueViolation, type PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { DealRepository } from '../../../application/ports.ts';
import { Deal, type DealSnapshot } from '../../../domain/deal.ts';
import type { DealTables } from './postgres_schema.ts';

const TABLE = 'deal_deals';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresDealPersistence(pg: PostgresContext): { deals: DealRepository } {
    const db = () => pg.tables<DealTables>();
    const restore = (row: { data: unknown }) => Deal.restore(row.data as DealSnapshot);
    return {
        deals: {
            save: async (deal) => {
                try {
                    await pg.save(TABLE, deal, deal.toSnapshot(), {
                        listing_id: deal.listingId,
                        status: deal.status,
                    });
                } catch (error) {
                    // Two signings at once: the domain service of each saw no rival, the index did.
                    if (isUniqueViolation(error, 'deal_one_binding_per_listing')) {
                        throw conflict('listing_taken', 'Another deal for this listing is already signed');
                    }
                    throw error;
                }
            },
            findById: async (id) => {
                const row = await db().selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst();
                return row ? restore(row) : null;
            },
            findByListing: async (listingId) => {
                const rows = await db().selectFrom(TABLE).select('data').where('listing_id', '=', listingId).execute();
                return rows.map(restore);
            },
            findWaitingSince: async (deadline) => {
                // ISO timestamps in UTC sort as text, so the snapshot field is compared as it is stored.
                const rows = await db()
                    .selectFrom(TABLE)
                    .select('data')
                    .where('status', '=', 'signing')
                    .where(sql<string>`data ->> 'signingStartedAt'`, '<=', deadline.toISOString())
                    .execute();
                return rows.map(restore);
            },
        },
    };
}
