import type { Actor } from '../../../../shared/application/ports.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../../shared/kernel/ids.ts';
import { Payer } from '../../domain/payer.ts';
import type { PaymentContext } from '../ports.ts';

/** What an account may see of its own card. */
export type CardView = { brand: string; last4: string };

/**
 * The account puts a card on file to be charged later without being asked again. The card comes
 * as a one-time token of the provider: the number never passes through this application.
 */
export const putCardOnFile =
    (ctx: PaymentContext) =>
    async (actor: Actor, cardToken: string): Promise<CardView> => {
        const payer =
            (await ctx.payers.findById(actor.accountId)) ??
            Payer.open({ accountId: actor.accountId, customerRef: await ctx.provider.openCustomer(actor.accountId) });
        const card = await ctx.provider.saveCard({ customerRef: payer.customerRef, cardToken });
        payer.putCardOnFile(card);
        await ctx.payers.save(payer);
        return { brand: card.brand, last4: card.last4 };
    };

/** The card the account is charged on. */
export const getCardOnFile =
    (ctx: PaymentContext) =>
    async (actor: Actor): Promise<CardView> => {
        const card = (await ctx.payers.findById(actor.accountId))?.card;
        if (!card) {
            throw notFound('Card', `of account ${actor.accountId}`);
        }
        return { brand: card.brand, last4: card.last4 };
    };

/** Whether the account could be charged at all: it has a card on file. */
export const canCharge =
    (ctx: PaymentContext) =>
    async (accountId: AccountId): Promise<boolean> =>
        !!(await ctx.payers.findById(accountId))?.card;
