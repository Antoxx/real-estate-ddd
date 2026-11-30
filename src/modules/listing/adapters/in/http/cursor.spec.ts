import { describe, expect, it } from 'vitest';
import { asId } from '../../../../../shared/kernel/ids.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';

const position = {
    currency: 'RUB',
    amount: 1_500_000_000,
    id: asId<'Listing'>('0b6f2c1e-1111-4222-8333-444455556666'),
};

describe('search cursor', () => {
    it('carries a place in the results there and back', () => {
        expect(decodeCursor(encodeCursor(position))).toEqual(position);
    });

    it('is safe to put into a URL as it is', () => {
        expect(encodeCursor(position)).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it.each([
        ['not base64 of anything', 'not-a-cursor'],
        ['not a list', Buffer.from('{"a":1}').toString('base64url')],
        ['a list of the wrong things', Buffer.from('["RUB","cheap","id"]').toString('base64url')],
        ['a negative amount', Buffer.from('["RUB",-1,"id"]').toString('base64url')],
        ['a list that is too short', Buffer.from('["RUB",1]').toString('base64url')],
    ])('refuses %s as a mistake of the caller', (_what, cursor) => {
        expect(() => decodeCursor(cursor)).toThrow(/not one this service has given out/);
    });
});
