import { notFound } from '../../../../shared/kernel/errors.ts';
import type { PropertyId } from '../../../../shared/kernel/ids.ts';
import type { PropertySnapshot } from '../../domain/property.ts';
import type { PropertyContext } from '../ports.ts';

/** Returns a property or `not_found`. */
export const getProperty =
    (ctx: PropertyContext) =>
    async (id: PropertyId): Promise<PropertySnapshot> => {
        const property = await ctx.properties.findById(id);
        if (!property) {
            throw notFound('Property', id);
        }
        return property.toSnapshot();
    };
