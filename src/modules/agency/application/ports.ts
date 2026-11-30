import type { Clock } from '../../../shared/application/ports.ts';
import type { AgencyId, MandateId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Agency } from '../domain/agency.ts';
import type { Mandate } from '../domain/mandate.ts';
import type { Ownership } from '../domain/representation.ts';

export type AgencyRepository = {
    save(agency: Agency): Promise<void>;
    findById(id: AgencyId): Promise<Agency | null>;
};

export type MandateRepository = {
    save(mandate: Mandate): Promise<void>;
    findById(id: MandateId): Promise<Mandate | null>;
    findByProperty(propertyId: PropertyId): Promise<Mandate[]>;
};

export type AgencyContext = {
    agencies: AgencyRepository;
    mandates: MandateRepository;
    /** Answers the question of the rules about mandates; see `domain/representation.ts`. */
    properties: Ownership;
    clock: Clock;
};
