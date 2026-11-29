import type { Clock } from '../../../shared/application/ports.ts';
import type { AccountId, AgencyId, MandateId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Agency } from '../domain/agency.ts';
import type { Mandate } from '../domain/mandate.ts';

export type AgencyRepository = {
    save(agency: Agency): Promise<void>;
    findById(id: AgencyId): Promise<Agency | null>;
};

export type MandateRepository = {
    save(mandate: Mandate): Promise<void>;
    findById(id: MandateId): Promise<Mandate | null>;
    findByProperty(propertyId: PropertyId): Promise<Mandate[]>;
};

/** What the agency context needs to know about properties. */
export type PropertyDirectory = {
    findOwner(propertyId: PropertyId): Promise<AccountId | null>;
};

export type AgencyContext = {
    agencies: AgencyRepository;
    mandates: MandateRepository;
    properties: PropertyDirectory;
    clock: Clock;
};
