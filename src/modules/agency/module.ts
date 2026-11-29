import type { Clock } from '../../shared/application/ports.ts';
import type { PropertyFacade } from '../property/index.ts';
import { agencyRouter } from './adapters/in/http/router.ts';
import { propertyDirectory } from './adapters/out/property_directory.ts';
import { agencyUseCases } from './application/index.ts';
import type { AgencyRepository, MandateRepository } from './application/ports.ts';
import type { AgencyFacade } from './facade.ts';

export type AgencyModuleDeps = {
    agencies: AgencyRepository;
    mandates: MandateRepository;
    property: PropertyFacade;
    clock: Clock;
};

/** Wires the context: ports and facades of other modules in, router and facade out. */
export function createAgencyModule(deps: AgencyModuleDeps) {
    const useCases = agencyUseCases({ ...deps, properties: propertyDirectory(deps.property) });
    const facade: AgencyFacade = { canActFor: useCases.canActFor };
    return { router: agencyRouter(useCases), facade };
}
