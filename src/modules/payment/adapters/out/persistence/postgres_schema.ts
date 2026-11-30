import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type PaymentTables = {
    /** One row per account that pays; the id is the id of the account. */
    payment_payers: Doc;
    payment_payments: Doc & { reference: string };
};

/** The tables of the payment context and how they came to be. */
export const paymentSchema: ModuleSchema = {
    module: 'payment',
    tables: ['payment_payers', 'payment_payments'],
    migrations: [
        {
            name: '001_payers_and_payments',
            up: statements(
                documentTable('payment_payers'),
                // The unique column is the safety net for "one payment per thing paid for".
                documentTable('payment_payments', ', reference text not null unique'),
            ),
        },
    ],
};
