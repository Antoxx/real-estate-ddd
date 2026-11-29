import type { AccountId, PropertyId } from '../../shared/kernel/ids.ts';
import type { PropertyKind } from '../../shared/kernel/published_language.ts';

export type PropertyView = {
    id: PropertyId;
    ownerId: AccountId;
    kind: PropertyKind;
    address: { country: string; city: string; street: string; building: string };
};

export type PropertyFacade = {
    findProperty(id: PropertyId): Promise<PropertyView | null>;
};
