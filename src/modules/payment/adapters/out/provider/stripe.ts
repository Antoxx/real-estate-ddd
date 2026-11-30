import { conflict } from '../../../../../shared/kernel/errors.ts';
import type { PaymentProvider } from '../../../application/ports.ts';

const API = 'https://api.stripe.com/v1';
const DEFAULT_TIMEOUT_MS = 30_000;

export type StripeOptions = {
    /** A secret key of test mode. A live key is refused by the configuration before it gets here. */
    secretKey: string;
    fetch?: typeof globalThis.fetch;
    timeoutMs?: number;
};

type StripeError = { type?: string; code?: string; decline_code?: string };
type Params = Record<string, string | number | boolean>;

/** The provider said no for a reason that trying again will not change. */
class StripeRefusal extends Error {
    constructor(
        readonly status: number,
        readonly reason: StripeError,
    ) {
        super(`Stripe answered ${status}: ${reason.type ?? 'unknown'} ${reason.code ?? ''}`.trim());
        this.name = 'StripeRefusal';
    }

    /** Whether the card itself is the reason, not the request. */
    get isAboutCard(): boolean {
        return this.reason.type === 'card_error';
    }

    /** What exactly is wrong with the card, in the provider's words. */
    get cardReason(): string {
        return this.reason.decline_code ?? this.reason.code ?? 'declined';
    }
}

/**
 * Stripe behind the port of the payment context. It speaks the REST API directly: four calls do
 * not need an SDK. Cards are charged "off session": the holder agreed once, when the card was
 * put on file, and is not around when the money is taken.
 *
 * A card that needs its holder to confirm a payment (3-D Secure) is refused: there is no screen
 * here to confirm on.
 */
export function stripePaymentProvider(options: StripeOptions): PaymentProvider {
    const send = options.fetch ?? globalThis.fetch;

    const post = async (path: string, params: Params, idempotencyKey?: string): Promise<Record<string, unknown>> => {
        const response = await send(`${API}${path}`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${options.secretKey}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                // Stripe answers a repeated key with what it answered the first time, and does nothing.
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            },
            body: new URLSearchParams(
                Object.entries(params).map(([key, value]): [string, string] => [key, String(value)]),
            ),
            signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
        const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok) {
            throw new StripeRefusal(response.status, (body.error ?? {}) as StripeError);
        }
        return body;
    };

    /** Turns "the card is the problem" into the error the port promises; anything else stays as it is. */
    const cardErrorAs = (code: 'card_refused' | 'payment_declined', what: string) => (error: unknown) => {
        if (error instanceof StripeRefusal && error.isAboutCard) {
            throw conflict(code, `${what}: ${error.cardReason}`);
        }
        throw error;
    };

    return {
        openCustomer: async (accountId) => {
            const customer = await post('/customers', { 'metadata[accountId]': accountId }, `customer:${accountId}`);
            return String(customer.id);
        },

        saveCard: async ({ customerRef, cardToken }) => {
            const setup = await post('/setup_intents', {
                customer: customerRef,
                payment_method: cardToken,
                'payment_method_types[0]': 'card',
                usage: 'off_session',
                confirm: true,
                'expand[0]': 'payment_method',
            }).catch(cardErrorAs('card_refused', 'The card cannot be put on file'));
            if (setup.status !== 'succeeded') {
                throw conflict('card_refused', `The card cannot be put on file: it needs its holder (${setup.status})`);
            }
            const method = setup.payment_method as { id: string; card?: { brand?: string; last4?: string } };
            return { ref: method.id, brand: method.card?.brand ?? 'unknown', last4: method.card?.last4 ?? '' };
        },

        charge: async ({ customerRef, cardRef, payerId, amount, reference }) => {
            const intent = await post(
                '/payment_intents',
                {
                    amount: amount.amount,
                    currency: amount.currency.toLowerCase(),
                    customer: customerRef,
                    payment_method: cardRef,
                    'payment_method_types[0]': 'card',
                    off_session: true,
                    confirm: true,
                    'metadata[reference]': reference,
                    'metadata[accountId]': payerId,
                },
                // The card is a part of the key: Stripe remembers a decline too, and a payer who
                // changed the card must not get the old answer.
                `charge:${reference}:${cardRef}`,
            ).catch(cardErrorAs('payment_declined', 'The card was declined'));
            if (intent.status !== 'succeeded') {
                throw conflict('payment_declined', `The payment did not go through (${intent.status})`);
            }
            return String(intent.id);
        },

        refund: async ({ chargeRef, payeeId, amount, reference, idempotencyKey }) => {
            const refund = await post(
                '/refunds',
                {
                    payment_intent: chargeRef,
                    amount: amount.amount,
                    'metadata[reference]': reference,
                    'metadata[accountId]': payeeId,
                },
                idempotencyKey,
            );
            if (refund.status === 'failed' || refund.status === 'canceled') {
                throw new Error(`Stripe could not pay the refund (${refund.status})`);
            }
        },
    };
}
