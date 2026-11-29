import type { PropertyId } from '../../../shared/kernel/ids.ts';
import type { Property } from '../domain/property.ts';

export type PropertyRepository = {
    save(property: Property): Promise<void>;
    findById(id: PropertyId): Promise<Property | null>;
};

export type PropertyContext = {
    properties: PropertyRepository;
};
