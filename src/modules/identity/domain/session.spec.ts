import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { Session } from './session.ts';

const now = new Date('2030-01-01T00:00:00.000Z');
const open = () => Session.open({ accountId: asId<'Account'>('a1'), tokenHash: 'digest', now, ttlHour: 24 });

describe('Session', () => {
    it('is active from its opening until its time runs out', () => {
        const session = open();

        expect(session.expiresAt).toBe('2030-01-02T00:00:00.000Z');
        expect(session.isActive(now)).toBe(true);
        expect(session.isActive(new Date('2030-01-01T23:59:59.999Z'))).toBe(true);
        expect(session.isActive(new Date('2030-01-02T00:00:00.000Z'))).toBe(false);
    });

    it('stops being active the moment it is revoked, and stays revoked since the first time', () => {
        const session = open();

        session.revoke(new Date('2030-01-01T10:00:00.000Z'));
        session.revoke(new Date('2030-01-01T11:00:00.000Z'));

        expect(session.isActive(new Date('2030-01-01T10:00:00.000Z'))).toBe(false);
        expect(session.toSnapshot().revokedAt).toBe('2030-01-01T10:00:00.000Z');
    });

    it('keeps the digest of the token and nothing the token could be made from', () => {
        expect(Object.keys(open().toSnapshot()).sort()).toEqual([
            'accountId',
            'expiresAt',
            'id',
            'revokedAt',
            'tokenHash',
            'version',
        ]);
    });
});
