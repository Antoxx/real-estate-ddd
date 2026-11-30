import { describe, expect, it } from 'vitest';
import { asId } from '../../../../../shared/kernel/ids.ts';
import { money } from '../../../../../shared/kernel/money.ts';
import { stripePaymentProvider } from './stripe.ts';

type Sent = { url: string; headers: Record<string, string>; form: Record<string, string> };

/** A Stripe that answers what it is told to and remembers what it was asked. */
function stripeAnswering(...answers: { status?: number; body: unknown }[]) {
    const sent: Sent[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
        sent.push({
            url,
            headers: init.headers as Record<string, string>,
            form: Object.fromEntries(init.body as URLSearchParams),
        });
        const { status = 200, body } = answers[sent.length - 1]!;
        return new Response(JSON.stringify(body), { status });
    }) as typeof globalThis.fetch;
    return { sent, provider: stripePaymentProvider({ secretKey: 'sk_test_123', fetch }) };
}

const account = asId<'Account'>('account-1');
const charge = {
    customerRef: 'cus_1',
    cardRef: 'pm_1',
    payerId: account,
    amount: money(150_000, 'RUB'),
    reference: 'b1',
    idempotencyKey: 'charge:d1',
};
const declined = {
    status: 402,
    body: { error: { type: 'card_error', code: 'card_declined', decline_code: 'insufficient_funds' } },
};

describe('Stripe payment provider', () => {
    it('opens one customer per account: the key of the request is the account', async () => {
        const { sent, provider } = stripeAnswering({ body: { id: 'cus_1' } });

        expect(await provider.openCustomer(account)).toBe('cus_1');
        expect(sent[0]).toMatchObject({
            url: 'https://api.stripe.com/v1/customers',
            headers: { Authorization: 'Bearer sk_test_123', 'Idempotency-Key': 'customer:account-1' },
            form: { 'metadata[accountId]': 'account-1' },
        });
    });

    it('puts a card on file for charges without its holder and answers with what to charge and to show', async () => {
        const { sent, provider } = stripeAnswering({
            body: { status: 'succeeded', payment_method: { id: 'pm_real', card: { brand: 'visa', last4: '4242' } } },
        });

        const card = await provider.saveCard({ customerRef: 'cus_1', cardToken: 'pm_card_visa' });

        expect(card).toEqual({ ref: 'pm_real', brand: 'visa', last4: '4242' });
        expect(sent[0]?.url).toBe('https://api.stripe.com/v1/setup_intents');
        expect(sent[0]?.form).toMatchObject({
            customer: 'cus_1',
            payment_method: 'pm_card_visa',
            usage: 'off_session',
            confirm: 'true',
        });
    });

    it('refuses a card that Stripe refuses or that needs its holder to confirm', async () => {
        const refused = stripeAnswering(declined);
        const needsHolder = stripeAnswering({ body: { status: 'requires_action' } });
        const save = { customerRef: 'cus_1', cardToken: 'pm_card_visa' };

        await expect(refused.provider.saveCard(save)).rejects.toMatchObject({ code: 'card_refused' });
        await expect(needsHolder.provider.saveCard(save)).rejects.toMatchObject({ code: 'card_refused' });
    });

    it('takes the money in minor units, off session, with the key it was given', async () => {
        const { sent, provider } = stripeAnswering({ body: { id: 'pi_1', status: 'succeeded' } });

        expect(await provider.charge(charge)).toBe('pi_1');
        expect(sent[0]?.url).toBe('https://api.stripe.com/v1/payment_intents');
        expect(sent[0]?.headers['Idempotency-Key']).toBe('charge:d1');
        expect(sent[0]?.form).toMatchObject({
            amount: '150000',
            currency: 'rub',
            customer: 'cus_1',
            payment_method: 'pm_1',
            off_session: 'true',
            confirm: 'true',
            'metadata[reference]': 'b1',
        });
    });

    it('tells a declined card from a failure nobody understands', async () => {
        const decline = stripeAnswering(declined);
        const unfinished = stripeAnswering({ body: { id: 'pi_1', status: 'requires_action' } });
        const down = { status: 500, body: { error: { type: 'api_error' } } };
        const outage = stripeAnswering(down, down);

        await expect(decline.provider.charge(charge)).rejects.toMatchObject({
            code: 'payment_declined',
            message: 'The card was declined: insufficient_funds',
        });
        await expect(unfinished.provider.charge(charge)).rejects.toMatchObject({ code: 'payment_declined' });
        await expect(outage.provider.charge(charge)).rejects.toThrow('Stripe answered 500: api_error');
        await expect(outage.provider.charge(charge)).rejects.not.toHaveProperty('code');
    });

    it('refunds against the charge with the key it was given, and fails when Stripe could not pay', async () => {
        const refund = {
            chargeRef: 'pi_1',
            payeeId: account,
            amount: money(500, 'RUB'),
            reference: 'b1',
            idempotencyKey: 'refund:1',
        };
        const paid = stripeAnswering({ body: { id: 're_1', status: 'succeeded' } });
        const failed = stripeAnswering({ body: { id: 're_1', status: 'failed' } });

        await paid.provider.refund(refund);

        expect(paid.sent[0]).toMatchObject({
            url: 'https://api.stripe.com/v1/refunds',
            headers: { 'Idempotency-Key': 'refund:1' },
            form: { payment_intent: 'pi_1', amount: '500' },
        });
        await expect(failed.provider.refund(refund)).rejects.toThrow('Stripe could not pay the refund');
    });

    it('never puts the secret key into an error', async () => {
        const { provider } = stripeAnswering({ status: 401, body: { error: { type: 'invalid_request_error' } } });

        const error = await provider.openCustomer(account).catch((caught: Error) => caught);

        expect(String(error)).not.toContain('sk_test_123');
    });
});
