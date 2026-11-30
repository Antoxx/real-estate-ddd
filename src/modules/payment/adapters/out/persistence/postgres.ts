import { isUniqueViolation, type PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { PayerRepository, PaymentRepository } from '../../../application/ports.ts';
import { Payer, type PayerSnapshot } from '../../../domain/payer.ts';
import { duplicatePayment, Payment, type PaymentSnapshot } from '../../../domain/payment.ts';
import type { PaymentTables } from './postgres_schema.ts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresPaymentPersistence(pg: PostgresContext): {
    payers: PayerRepository;
    payments: PaymentRepository;
} {
    const db = () => pg.tables<PaymentTables>();
    return {
        payers: {
            save: (payer) => pg.save('payment_payers', payer, payer.toSnapshot()),
            findById: async (accountId) => {
                const row = await db()
                    .selectFrom('payment_payers')
                    .select('data')
                    .where('id', '=', accountId)
                    .executeTakeFirst();
                return row ? Payer.restore(row.data as PayerSnapshot) : null;
            },
        },
        payments: {
            save: async (payment) => {
                try {
                    await pg.save('payment_payments', payment, payment.toSnapshot(), { reference: payment.reference });
                } catch (error) {
                    // Two charges for one thing at once: each found no payment, the column did.
                    if (isUniqueViolation(error, 'payment_payments_reference_key')) {
                        throw duplicatePayment(payment.reference);
                    }
                    throw error;
                }
            },
            findByReference: async (reference) => {
                const row = await db()
                    .selectFrom('payment_payments')
                    .select('data')
                    .where('reference', '=', reference)
                    .executeTakeFirst();
                return row ? Payment.restore(row.data as PaymentSnapshot) : null;
            },
        },
    };
}
