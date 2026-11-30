import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type DealTables = {
    deal_deals: Doc & { listing_id: string; status: string };
};

/** The tables of the deal context and how they came to be. */
export const dealSchema: ModuleSchema = {
    module: 'deal',
    tables: ['deal_deals'],
    migrations: [
        {
            name: '001_deals',
            up: statements(
                documentTable('deal_deals', ', listing_id text not null'),
                'create index on deal_deals (listing_id)',
            ),
        },
        {
            name: '002_one_binding_per_listing',
            up: statements(
                'alter table deal_deals add column status text',
                `update deal_deals set status = data ->> 'status'`,
                'alter table deal_deals alter column status set not null',
                // Safety net for the rule "a listing is taken by one deal": two signings at the same
                // moment both see no rival, and only the database can tell them apart.
                `create unique index deal_one_binding_per_listing
           on deal_deals (listing_id) where status in ('signed', 'closed')`,
            ),
        },
        {
            name: '003_lease_signing',
            up: statements(
                // The new fields of the deal snapshot, for the deals that exist by now.
                `update deal_deals
           set data = data || '{"signingStartedAt": null, "signingFailure": null}'::jsonb`,
                // A lease takes the listing as soon as its signing starts.
                'drop index deal_one_binding_per_listing',
                `create unique index deal_one_binding_per_listing
           on deal_deals (listing_id) where status in ('signing', 'signed', 'closed')`,
            ),
        },
        {
            name: '004_lease_signing_attempt',
            // Attempts are numbered from now on. What was reserved before carries the bare id of
            // the deal as its reference, which reads as attempt 0.
            up: statements(`update deal_deals set data = data || '{"signingAttempt": 0}'::jsonb`),
        },
        {
            name: '005_closing',
            up: statements(
                // The new field of the deal snapshot, for the deals that exist by now.
                `update deal_deals set data = data || '{"closingFailure": null}'::jsonb`,
                // A deal that is being closed still takes the listing.
                'drop index deal_one_binding_per_listing',
                `create unique index deal_one_binding_per_listing
           on deal_deals (listing_id) where status in ('signing', 'signed', 'closing', 'closed')`,
            ),
        },
    ],
};
