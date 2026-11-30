import { expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { newId } from '../../../../../shared/kernel/ids.ts';
import { Property } from '../../../domain/property.ts';
import type { PropertyDetails } from '../../../domain/property_details.ts';
import { inMemoryPropertyPersistence } from './in_memory.ts';
import { propertySchema } from './postgres_schema.ts';
import { postgresPropertyPersistence } from './postgres.ts';

const ADDRESS = { country: 'RU', city: 'Moscow', street: 'Tverskaya', building: '1' };
const property = (details: PropertyDetails = { kind: 'apartment', areaM2: 54, rooms: 2, floor: 3, totalFloors: 9 }) =>
    Property.register({ ownerId: newId(), address: ADDRESS, details });

persistenceContract(
    'PropertyRepository contract',
    { inMemory: inMemoryPropertyPersistence, postgres: postgresPropertyPersistence, schema: propertySchema },
    (storage) => {
        itBehavesLikeARepository({
            repository: () => storage().properties,
            uow: () => storage().uow,
            create: property,
            change: (saved) => saved.transferOwnership(newId()),
        });

        it('keeps the details of every kind of real estate as they were', async () => {
            const kinds: PropertyDetails[] = [
                { kind: 'house', areaM2: 120, landAreaM2: 600, floors: 2, bedrooms: 4 },
                { kind: 'land', areaM2: 1000, purpose: 'agricultural' },
                { kind: 'garage', areaM2: 18, type: 'parking_space' },
                { kind: 'commercial', areaM2: 80.5, purpose: 'retail' },
            ];
            for (const details of kinds) {
                const saved = property(details);
                await storage().properties.save(saved);

                expect((await storage().properties.findById(saved.id))?.details).toEqual(details);
            }
        });

        it('keeps an address with a unit and an address without one apart', async () => {
            const withUnit = Property.register({
                ownerId: newId(),
                address: { ...ADDRESS, unit: '12' },
                details: { kind: 'land', areaM2: 1, purpose: 'residential' },
            });
            const withoutUnit = property();
            await storage().properties.save(withUnit);
            await storage().properties.save(withoutUnit);

            expect((await storage().properties.findById(withUnit.id))?.address.unit).toBe('12');
            expect((await storage().properties.findById(withoutUnit.id))?.address.unit).toBeUndefined();
        });
    },
);
