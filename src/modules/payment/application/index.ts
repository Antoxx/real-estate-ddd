import type { PaymentContext } from './ports.ts';
import { canCharge, getCardOnFile, putCardOnFile } from './use_cases/cards.ts';
import { charge } from './use_cases/charge.ts';
import { refund } from './use_cases/refund.ts';

/** Binds every use case of the context to its ports. */
export const paymentUseCases = (ctx: PaymentContext) => ({
    putCardOnFile: putCardOnFile(ctx),
    getCardOnFile: getCardOnFile(ctx),
    canCharge: canCharge(ctx),
    charge: charge(ctx),
    refund: refund(ctx),
});
export type PaymentUseCases = ReturnType<typeof paymentUseCases>;
