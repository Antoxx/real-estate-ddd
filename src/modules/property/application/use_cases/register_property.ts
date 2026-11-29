import type { Actor } from '../../../../shared/application/ports.ts';
import type { PropertyDetails } from '../../domain/property_details.ts';
import { Property, type Address, type PropertySnapshot } from '../../domain/property.ts';
import type { PropertyContext } from '../ports.ts';

/** The account that registers a property becomes its owner. */
export const registerProperty =
    (ctx: PropertyContext) =>
    async (actor: Actor, input: { address: Address; details: PropertyDetails }): Promise<PropertySnapshot> => {
        const property = Property.register({ ownerId: actor.accountId, ...input });
        await ctx.properties.save(property);
        return property.toSnapshot();
    };
