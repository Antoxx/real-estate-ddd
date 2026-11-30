import type { DealContext } from './ports.ts';
import { applyForDeal } from './use_cases/apply_for_deal.ts';
import { closeDeal, payForClosing } from './use_cases/close_deal.ts';
import { agreeTerms, getDeal, withdrawFromDeal } from './use_cases/negotiate.ts';
import { abortLeaseSigning, confirmLeaseSigning, giveUpStuckSignings } from './use_cases/lease_signing.ts';
import { signDeal } from './use_cases/sign_deal.ts';

/** Binds every use case of the context to its ports. */
export const dealUseCases = (ctx: DealContext) => ({
    applyForDeal: applyForDeal(ctx),
    getDeal: getDeal(ctx),
    agreeTerms: agreeTerms(ctx),
    signDeal: signDeal(ctx),
    confirmLeaseSigning: confirmLeaseSigning(ctx),
    abortLeaseSigning: abortLeaseSigning(ctx),
    giveUpStuckSignings: giveUpStuckSignings(ctx),
    closeDeal: closeDeal(ctx),
    payForClosing: payForClosing(ctx),
    withdrawFromDeal: withdrawFromDeal(ctx),
});
export type DealUseCases = ReturnType<typeof dealUseCases>;
