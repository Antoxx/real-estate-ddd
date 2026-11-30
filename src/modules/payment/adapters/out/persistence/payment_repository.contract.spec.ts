import { expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { newId } from '../../../../../shared/kernel/ids.ts';
import { money } from '../../../../../shared/kernel/money.ts';
import { Payer } from '../../../domain/payer.ts';
import { Payment } from '../../../domain/payment.ts';
import { inMemoryPaymentPersistence } from './in_memory.ts';
import { paymentSchema } from './postgres_schema.ts';
import { postgresPaymentPersistence } from './postgres.ts';

const payer = () => Payer.open({ accountId: newId(), customerRef: `cus_${newId()}` });
const payment = (reference: string = newId()) =>
    Payment.taken({ reference, payerId: newId(), amount: money(1000, 'RUB'), chargeRef: `ch_${newId()}` });

persistenceContract(
    'Payment persistence contract',
    { inMemory: inMemoryPaymentPersistence, postgres: postgresPaymentPersistence, schema: paymentSchema },
    (storage) => {
        itBehavesLikeARepository({
            repository: () => storage().payers,
            uow: () => storage().uow,
            create: payer,
            change: (subject) => subject.putCardOnFile({ ref: 'pm_1', brand: 'visa', last4: '4242' }),
        });

        it('finds a payment by what was paid for, with the refunds recorded since', async () => {
            const saved = payment();
            await storage().payments.save(saved);

            const found = await storage().payments.findByReference(saved.reference);
            found?.recordRefund('key', money(400, 'RUB'));
            await storage().payments.save(found!);

            expect((await storage().payments.findByReference(saved.reference))?.toSnapshot()).toEqual({
                ...saved.toSnapshot(),
                version: 2,
                refunds: [{ key: 'key', amount: money(400, 'RUB') }],
            });
            expect(await storage().payments.findByReference(newId())).toBeNull();
        });

        it('refuses a second payment for the same thing, even when nobody checked first', async () => {
            const reference = newId();
            await storage().payments.save(payment(reference));

            await expect(storage().payments.save(payment(reference))).rejects.toMatchObject({
                code: 'duplicate_payment',
            });
        });

        it('forgets a payment written in a unit of work that failed', async () => {
            const saved = payment();

            const failed = storage().uow.run(async () => {
                await storage().payments.save(saved);
                throw new Error('boom');
            });

            await expect(failed).rejects.toThrow('boom');
            expect(await storage().payments.findByReference(saved.reference)).toBeNull();
        });
    },
);
