import { propertyRouter } from './adapters/in/http/router.ts';
import { propertyUseCases } from './application/index.ts';
import type { PropertyContext } from './application/ports.ts';
import type { PropertyFacade } from './facade.ts';

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createPropertyModule(ctx: PropertyContext) {
    const useCases = propertyUseCases(ctx);
    const facade: PropertyFacade = {
        findProperty: async (id) => {
            const property = await ctx.properties.findById(id);
            return property && { id: property.id, ownerId: property.ownerId, kind: property.details.kind };
        },
        transferOwnership: useCases.transferOwnership,
    };
    return { router: propertyRouter(useCases), facade };
}
