import type { EventSubscriber } from '../../shared/application/ports.ts';
import { subscribeToDealEvents } from './adapters/in/events/deal_events.ts';
import { propertyRouter } from './adapters/in/http/router.ts';
import { propertyUseCases } from './application/index.ts';
import type { PropertyContext } from './application/ports.ts';
import type { PropertyFacade } from './facade.ts';

export type PropertyModuleDeps = PropertyContext & { events: EventSubscriber };

/** Wires the context: ports and events of other modules in, router and facade out. */
export function createPropertyModule({ events, ...ctx }: PropertyModuleDeps) {
    const useCases = propertyUseCases(ctx);
    subscribeToDealEvents(events, useCases);
    const facade: PropertyFacade = {
        findProperty: async (id) => {
            const property = await ctx.properties.findById(id);
            if (!property) {
                return null;
            }
            const { country, city, street, building } = property.address;
            return {
                id: property.id,
                ownerId: property.ownerId,
                kind: property.details.kind,
                address: { country, city, street, building },
            };
        },
    };
    return { router: propertyRouter(useCases), facade };
}
