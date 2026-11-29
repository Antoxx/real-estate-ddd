import type { PropertyContext } from './ports.ts';
import { getProperty } from './use_cases/get_property.ts';
import { registerProperty } from './use_cases/register_property.ts';
import { transferOwnership } from './use_cases/transfer_ownership.ts';

/** Binds every use case of the context to its ports. */
export const propertyUseCases = (ctx: PropertyContext) => ({
    registerProperty: registerProperty(ctx),
    getProperty: getProperty(ctx),
    transferOwnership: transferOwnership(ctx),
});
export type PropertyUseCases = ReturnType<typeof propertyUseCases>;
