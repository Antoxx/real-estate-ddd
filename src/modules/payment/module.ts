import { paymentRouter } from './adapters/in/http/router.ts';
import { paymentUseCases } from './application/index.ts';
import type { PaymentContext } from './application/ports.ts';
import type { PaymentFacade } from './facade.ts';

/** Wires the context: ports in, router and facade out. */
export function createPaymentModule(ctx: PaymentContext) {
    const useCases = paymentUseCases(ctx);
    const facade: PaymentFacade = {
        canCharge: useCases.canCharge,
        charge: useCases.charge,
        refund: useCases.refund,
    };
    return { router: paymentRouter(useCases), facade };
}
