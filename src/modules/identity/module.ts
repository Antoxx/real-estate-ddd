import { identityRouter } from './adapters/in/http/router.ts';
import { identityUseCases } from './application/index.ts';
import type { IdentityContext } from './application/ports.ts';
import type { IdentityFacade } from './facade.ts';

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createIdentityModule(ctx: IdentityContext) {
    const facade: IdentityFacade = {
        accountExists: async (id) => (await ctx.accounts.findById(id)) !== null,
    };
    return { router: identityRouter(identityUseCases(ctx)), facade };
}
