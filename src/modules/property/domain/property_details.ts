import { invariant } from '../../../shared/kernel/errors.ts';

/**
 * What differs between the five kinds of real estate. A discriminated union instead of
 * a class per kind: the kinds differ in data, not in behaviour.
 */
export type PropertyDetails =
    | { kind: 'apartment'; areaM2: number; rooms: number; floor: number; totalFloors: number }
    | { kind: 'house'; areaM2: number; landAreaM2: number; floors: number; bedrooms: number }
    | { kind: 'land'; areaM2: number; purpose: 'residential' | 'agricultural' | 'commercial' }
    | { kind: 'garage'; areaM2: number; type: 'garage' | 'parking_space' }
    | { kind: 'commercial'; areaM2: number; purpose: 'office' | 'retail' | 'warehouse' | 'other' };

/** Checks the details that only one kind of real estate has. */
export function assertValidDetails(details: PropertyDetails): void {
    invariant(details.areaM2 > 0, 'invalid_property', 'Area must be positive');
    if (details.kind === 'apartment') {
        invariant(details.rooms >= 0, 'invalid_property', 'Rooms must not be negative');
        invariant(
            details.floor <= details.totalFloors,
            'invalid_property',
            'Floor must not exceed the number of floors in the building',
        );
    }
    if (details.kind === 'house') {
        invariant(details.floors >= 1, 'invalid_property', 'A house has at least one floor');
        invariant(details.landAreaM2 >= 0, 'invalid_property', 'Land area must not be negative');
    }
}
