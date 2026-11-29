import type { PropertyFacade } from '../../../property/index.ts';
import type { PropertyDirectory } from '../../application/ports.ts';

/** Adapts the property facade to the port this context declares. */
export const propertyDirectory = (property: PropertyFacade): PropertyDirectory => ({
    findOwner: async (propertyId) => (await property.findProperty(propertyId))?.ownerId ?? null,
});
