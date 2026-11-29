import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { PropertyContext } from '../ports.ts';

/** Not exposed over HTTP: the owner changes only as a reaction to a closed purchase. */
export const transferOwnership =
    (ctx: PropertyContext) =>
    async (id: PropertyId, newOwnerId: AccountId): Promise<void> => {
        const property = await ctx.properties.findById(id);
        if (!property) {
            throw notFound('Property', id);
        }
        property.transferOwnership(newOwnerId);
        await ctx.properties.save(property);
    };
