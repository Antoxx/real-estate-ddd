import { describe, expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { localDate } from '../../../../../shared/kernel/dates.ts';
import { newId, type AccountId, type PropertyId } from '../../../../../shared/kernel/ids.ts';
import { Agency } from '../../../domain/agency.ts';
import { Mandate } from '../../../domain/mandate.ts';
import { inMemoryAgencyPersistence } from './in_memory.ts';
import { agencySchema } from './postgres_schema.ts';
import { postgresAgencyPersistence } from './postgres.ts';

const agency = (directorId: AccountId = newId()) => Agency.found({ name: 'Keys', directorId });
const mandate = (propertyId: PropertyId = newId(), grantedBy: AccountId = newId()) =>
    Mandate.grant({
        propertyId,
        grantedBy,
        agencyId: newId(),
        offerTypes: ['sale', 'long_term_rent'],
        validUntil: '2031-01-01',
        today: localDate('2030-01-01'),
    });

persistenceContract(
    'Agency persistence contract',
    { inMemory: inMemoryAgencyPersistence, postgres: postgresAgencyPersistence, schema: agencySchema },
    (storage) => {
        describe('AgencyRepository', () => {
            itBehavesLikeARepository({
                repository: () => storage().agencies,
                uow: () => storage().uow,
                create: agency,
                change: (saved) => saved.addAgent(saved.directorId, newId()),
            });

            it('keeps the agents in the order they joined', async () => {
                const saved = agency();
                const [first, second] = [newId<'Account'>(), newId<'Account'>()];
                saved.addAgent(saved.directorId, first);
                saved.addAgent(saved.directorId, second);
                await storage().agencies.save(saved);

                const loaded = await storage().agencies.findById(saved.id);

                expect(loaded?.toSnapshot().agentIds).toEqual([saved.directorId, first, second]);
            });
        });

        describe('MandateRepository', () => {
            itBehavesLikeARepository({
                repository: () => storage().mandates,
                uow: () => storage().uow,
                create: mandate,
                change: (saved) => saved.revoke(saved.grantedBy),
            });

            it('finds every mandate of a property, revoked ones included, and none of another property', async () => {
                const [propertyId, owner] = [newId<'Property'>(), newId<'Account'>()];
                const [working, revoked, foreign] = [mandate(propertyId, owner), mandate(propertyId, owner), mandate()];
                revoked.revoke(owner);
                for (const saved of [working, revoked, foreign]) {
                    await storage().mandates.save(saved);
                }

                const found = await storage().mandates.findByProperty(propertyId);

                expect(found.map((item) => item.id).sort()).toEqual([working.id, revoked.id].sort());
                expect(await storage().mandates.findByProperty(newId())).toEqual([]);
            });
        });
    },
);
