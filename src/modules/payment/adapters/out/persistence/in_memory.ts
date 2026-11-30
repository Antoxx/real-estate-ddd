import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { PayerRepository, PaymentRepository } from '../../../application/ports.ts';
import { Payer, type PayerSnapshot } from '../../../domain/payer.ts';
import { duplicatePayment, Payment, type PaymentSnapshot } from '../../../domain/payment.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryPaymentPersistence(db: InMemoryDatabase): {
    payers: PayerRepository;
    payments: PaymentRepository;
} {
    const payers = db.store<PayerSnapshot>();
    const payments = db.store<PaymentSnapshot>();
    return {
        payers: {
            save: async (payer) => payers.save(payer, payer.toSnapshot()),
            findById: async (accountId) => {
                const row = payers.get(accountId);
                return row ? Payer.restore(row) : null;
            },
        },
        payments: {
            save: async (payment) => {
                // The same safety net as the unique column of the PostgreSQL adapter.
                const twins = payments.find((row) => row.reference === payment.reference && row.id !== payment.id);
                if (twins.length > 0) {
                    throw duplicatePayment(payment.reference);
                }
                payments.save(payment, payment.toSnapshot());
            },
            findByReference: async (reference) => {
                const [row] = payments.find((candidate) => candidate.reference === reference);
                return row ? Payment.restore(row) : null;
            },
        },
    };
}
