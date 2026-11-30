import { describe, expect, it } from 'vitest';
import { localDate } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { assertMayManage, mayManage, type ManagementQuery, type Representation } from './management.ts';

const [owner, agent, stranger] = [asId<'Account'>('owner'), asId<'Account'>('agent'), asId<'Account'>('stranger')];
const property = { id: asId<'Property'>('p1'), ownerId: owner };
const query = (accountId = agent): ManagementQuery => ({
    accountId,
    property,
    offerType: 'sale',
    on: localDate('2030-03-01'),
});

/** A representation that knows one agent and remembers what it was asked. */
function setup() {
    const asked: unknown[] = [];
    const representation: Representation = {
        canActFor: async (question) => {
            asked.push(question);
            return question.accountId === agent;
        },
    };
    return { representation, asked };
}

describe('managing the offers for a property', () => {
    it('is the right of the owner, and nobody is asked to vouch for them', async () => {
        const { representation, asked } = setup();

        expect(await mayManage(query(owner), representation)).toBe(true);
        expect(asked).toEqual([]);
    });

    it('is the right of whoever acts for the owner in that kind of deal on that day', async () => {
        const { representation, asked } = setup();

        expect(await mayManage(query(agent), representation)).toBe(true);
        expect(asked).toEqual([{ accountId: 'agent', propertyId: 'p1', offerType: 'sale', on: '2030-03-01' }]);
    });

    it('is not the right of anybody else', async () => {
        const { representation } = setup();

        expect(await mayManage(query(stranger), representation)).toBe(false);
        await expect(assertMayManage(query(stranger), representation)).rejects.toMatchObject({ kind: 'forbidden' });
        await expect(assertMayManage(query(agent), representation)).resolves.toBeUndefined();
    });
});
