import { describe, expect, it } from 'vitest';
import { localDate } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Agency } from './agency.ts';
import { Mandate } from './mandate.ts';
import { actsForOwner, type Errand } from './representation.ts';

const account = (id: string) => asId<'Account'>(id);
const [owner, director, agent, stranger] = [
    account('owner'),
    account('director'),
    account('agent'),
    account('stranger'),
];
const errand: Errand = { offerType: 'sale', on: localDate('2030-03-01'), ownerId: owner };

function setup() {
    const agency = Agency.found({ name: 'Keys', directorId: director });
    agency.addAgent(director, agent);
    const mandate = Mandate.grant({
        propertyId: asId<'Property'>('p1'),
        grantedBy: owner,
        agencyId: agency.id,
        offerTypes: ['sale'],
        validUntil: '2030-06-01',
        today: localDate('2030-01-01'),
    });
    return { agency, mandate };
}

describe('acting for the owner', () => {
    it('lets every agent of the trusted agency act, and nobody else', () => {
        const { agency, mandate } = setup();

        expect(actsForOwner(agent, [mandate], [agency], errand)).toBe(true);
        expect(actsForOwner(director, [mandate], [agency], errand)).toBe(true);
        expect(actsForOwner(stranger, [mandate], [agency], errand)).toBe(false);
    });

    it('covers only the offer types and the days of the mandate', () => {
        const { agency, mandate } = setup();

        expect(actsForOwner(agent, [mandate], [agency], { ...errand, offerType: 'short_term_rent' })).toBe(false);
        expect(actsForOwner(agent, [mandate], [agency], { ...errand, on: localDate('2030-06-02') })).toBe(false);
    });

    it('stops with a revoked mandate and with a change of the owner', () => {
        const { agency, mandate } = setup();

        expect(actsForOwner(agent, [mandate], [agency], { ...errand, ownerId: stranger })).toBe(false);
        mandate.revoke(owner);
        expect(actsForOwner(agent, [mandate], [agency], errand)).toBe(false);
    });

    it('does not take an agent of another agency for a trusted one', () => {
        const { mandate } = setup();
        const other = Agency.found({ name: 'Doors', directorId: agent });

        expect(actsForOwner(agent, [mandate], [other], errand)).toBe(false);
    });
});
