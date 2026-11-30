import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import { actorOf, parse } from '../../../../../shared/infra/http/http.ts';
import type { PaymentUseCases } from '../../../application/index.ts';
import type { CardView } from '../../../application/use_cases/cards.ts';

const cardTokenSchema = z.object({
    token: z.string().regex(/^[A-Za-z0-9_]{1,200}$/, 'A token of the payment provider, for example pm_card_visa'),
});
const cardSchema = z
    .strictObject({ brand: z.string(), last4: z.string() })
    .meta({ id: 'Card' }) satisfies z.ZodType<CardView>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function paymentRouter(useCases: PaymentUseCases): Router {
    const api = documentedRouter('Payments');
    api.post(
        '/payment-methods',
        {
            summary: 'Put a card on file, replacing the previous one: a one-time token of the payment provider',
            body: cardTokenSchema,
            status: 201,
            response: cardSchema,
        },
        async (req, res) => {
            const { token } = parse(cardTokenSchema, req.body);
            res.status(201).json(await useCases.putCardOnFile(actorOf(res), token));
        },
    );
    api.get(
        '/payment-methods/current',
        { summary: 'The card the account is charged on', response: cardSchema },
        async (_req, res) => {
            res.json(await useCases.getCardOnFile(actorOf(res)));
        },
    );
    return api.router;
}
