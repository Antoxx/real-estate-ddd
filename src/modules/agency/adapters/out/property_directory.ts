import type { PropertyFacade } from '../../../property/index.ts';
import type { Ownership } from '../../domain/representation.ts';

/** Adapts the property facade to the port this context declares. */
export const propertyDirectory = (property: PropertyFacade): Ownership => ({
    findOwner: async (propertyId) => (await property.findProperty(propertyId))?.ownerId ?? null,
});
