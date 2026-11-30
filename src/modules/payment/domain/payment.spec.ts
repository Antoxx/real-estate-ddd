import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { money } from '../../../shared/kernel/money.ts';
import { Payer } from './payer.ts';
import { Payment } from './payment.ts';

const RUB = (amount: number) => money(amount, 'RUB');
const taken = () =>
    Payment.taken({ reference: 'booking-1', payerId: asId<'Account'>('a1'), amount: RUB(1000), chargeRef: 'ch_1' });

describe('Payment', () => {
    it('gives back in parts up to what was paid, and not a kopeck more', () => {
        const payment = taken();

        payment.recordRefund('first', RUB(400));
        payment.recordRefund('second', RUB(600));

        expect(payment.refunded).toEqual(RUB(1000));
        expect(() => payment.assertCanRefund(RUB(1))).toThrow(
            expect.objectContaining({ code: 'refund_exceeds_payment' }),
        );
    });

    it('records the same refund once, however many times it is told', () => {
        const payment = taken();

        payment.recordRefund('key', RUB(700));
        payment.recordRefund('key', RUB(700));

        expect(payment.hasRefund('key')).toBe(true);
        expect(payment.refunded).toEqual(RUB(700));
    });

    it('refuses a refund in another currency', () => {
        expect(() => taken().assertCanRefund(money(1, 'USD'))).toThrow(
            expect.objectContaining({ code: 'currency_mismatch' }),
        );
    });
});

describe('Payer', () => {
    const payer = () => Payer.open({ accountId: asId<'Account'>('a1'), customerRef: 'cus_1' });

    it('cannot be charged until a card is on file', () => {
        expect(() => payer().cardToCharge()).toThrow(expect.objectContaining({ code: 'no_payment_method' }));
    });

    it('is charged on the card that was put on file last', () => {
        const subject = payer();

        subject.putCardOnFile({ ref: 'pm_1', brand: 'visa', last4: '4242' });
        subject.putCardOnFile({ ref: 'pm_2', brand: 'mastercard', last4: '4444' });

        expect(subject.cardToCharge().ref).toBe('pm_2');
    });
});
