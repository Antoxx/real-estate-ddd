import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { DealRepository } from '../../../application/ports.ts';
import { Deal, type DealSnapshot } from '../../../domain/deal.ts';

const TABLE = 'deal_deals';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresDealPersistence(pg: PostgresContext): { deals: DealRepository } {
    const restore = (row: { data: unknown }) => Deal.restore(row.data as DealSnapshot);
    return {
        deals: {
            save: (deal) => pg.save(TABLE, deal, deal.toSnapshot(), { listing_id: deal.listingId }),
            findById: async (id) => {
                const row = await pg.db.selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst();
                return row ? restore(row) : null;
            },
            findByListing: async (listingId) => {
                const rows = await pg.db.selectFrom(TABLE).select('data').where('listing_id', '=', listingId).execute();
                return rows.map(restore);
            },
        },
    };
}
