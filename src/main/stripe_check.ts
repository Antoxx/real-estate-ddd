import { stripePaymentProvider } from '../modules/payment/index.ts';
import { loadConfig } from '../shared/infra/config.ts';
import { newId, type AccountId } from '../shared/kernel/ids.ts';
import { money } from '../shared/kernel/money.ts';

/**
 * Walks the real Stripe of test mode through everything the application asks of a payment
 * provider, with Stripe's own test cards. No money moves: the key is refused unless it is a
 * test one. Run it after putting STRIPE_SECRET_KEY into the environment.
 */
const { stripeSecretKey } = loadConfig();
if (!stripeSecretKey) {
    console.error('STRIPE_SECRET_KEY is not set');
    process.exit(1);
}
const provider = stripePaymentProvider({ secretKey: stripeSecretKey });
const accountId: AccountId = newId();
const reference = `check-${newId()}`;
const amount = money(1500, 'USD');

const step = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const result = await work();
    console.log(`ok  ${name}`);
    return result;
};
const codeOf = (work: Promise<unknown>) =>
    work.then(
        () => 'no error',
        (error: { code?: string }) => error.code ?? String(error),
    );

const customerRef = await step('open a customer', () => provider.openCustomer(accountId));
await step('the same account is the same customer', async () => {
    if ((await provider.openCustomer(accountId)) !== customerRef) {
        throw new Error('A second customer was opened for one account');
    }
});
const card = await step('put a card on file', () => provider.saveCard({ customerRef, cardToken: 'pm_card_visa' }));
const payment = { customerRef, cardRef: card.ref, payerId: accountId, amount, reference, idempotencyKey: reference };
const chargeRef = await step('charge the card', () => provider.charge(payment));
await step('the same charge again takes nothing new', async () => {
    if ((await provider.charge(payment)) !== chargeRef) {
        throw new Error('The card was charged twice for one key');
    }
});
const refund = {
    chargeRef,
    payeeId: accountId,
    amount: money(500, 'USD'),
    reference,
    idempotencyKey: `${reference}:1`,
};
await step('refund a part', () => provider.refund(refund));
await step('the same refund again pays nothing new', () => provider.refund(refund));
await step('refund the rest', () =>
    provider.refund({ ...refund, amount: money(1000, 'USD'), idempotencyKey: `${reference}:2` }),
);
await step('a refund beyond the charge fails', async () => {
    const answer = await codeOf(provider.refund({ ...refund, idempotencyKey: `${reference}:3` }));
    if (answer === 'no error') {
        throw new Error('Stripe paid back more than was charged');
    }
});
await step('a card that is declined when charged', async () => {
    const declining = await provider.saveCard({ customerRef, cardToken: 'pm_card_chargeCustomerFail' });
    const answer = await codeOf(
        provider.charge({
            ...payment,
            cardRef: declining.ref,
            reference: `${reference}-declined`,
            idempotencyKey: `${reference}-declined`,
        }),
    );
    if (answer !== 'payment_declined') {
        throw new Error(`Expected payment_declined, got ${answer}`);
    }
});
await step('a card that cannot be put on file', async () => {
    const answer = await codeOf(provider.saveCard({ customerRef, cardToken: 'pm_card_chargeDeclined' }));
    if (answer !== 'card_refused') {
        throw new Error(`Expected card_refused, got ${answer}`);
    }
});
console.log(`Stripe test mode works. Card ${card.brand} •••• ${card.last4}, charge ${chargeRef}.`);
