import { expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { newId } from '../../../../../shared/kernel/ids.ts';
import { Account } from '../../../domain/account.ts';
import { Session } from '../../../domain/session.ts';
import { inMemoryIdentityPersistence } from './in_memory.ts';
import { identitySchema } from './postgres_schema.ts';
import { postgresIdentityPersistence } from './postgres.ts';

const now = new Date('2030-01-01T00:00:00.000Z');
const account = (email = `${newId()}@contract.test`) => Account.register({ name: 'Ann', email });

persistenceContract(
    'AccountRepository contract',
    { inMemory: inMemoryIdentityPersistence, postgres: postgresIdentityPersistence, schema: identitySchema },
    (storage) => {
        itBehavesLikeARepository({
            repository: () => storage().accounts,
            uow: () => storage().uow,
            create: account,
        });

        it('finds an account by its email, and nothing by an email nobody has', async () => {
            const saved = account();
            await storage().accounts.save(saved);

            expect((await storage().accounts.findByEmail(saved.email))?.id).toBe(saved.id);
            expect(await storage().accounts.findByEmail(`${newId()}@contract.test`)).toBeNull();
        });

        it('keeps a password hash by account, replaces it, and knows none for an account without one', async () => {
            const [saved, other] = [account(), account()];

            await storage().credentials.setPasswordHash(saved.id, 'first');
            await storage().credentials.setPasswordHash(saved.id, 'second');

            expect(await storage().credentials.findPasswordHash(saved.id)).toBe('second');
            expect(await storage().credentials.findPasswordHash(other.id)).toBeNull();
        });

        it('finds a session by the digest of its token, with what was changed in it', async () => {
            const session = Session.open({ accountId: newId(), tokenHash: newId(), now, ttlHour: 1 });
            await storage().sessions.save(session);

            const found = await storage().sessions.findByTokenHash(session.tokenHash);
            found?.revoke(now);
            await storage().sessions.save(found!);

            expect((await storage().sessions.findByTokenHash(session.tokenHash))?.isActive(now)).toBe(false);
            expect(await storage().sessions.findByTokenHash(newId())).toBeNull();
        });

        it('forgets a password hash and a session written in a unit of work that failed', async () => {
            const saved = account();
            const session = Session.open({ accountId: saved.id, tokenHash: newId(), now, ttlHour: 1 });

            const failed = storage().uow.run(async () => {
                await storage().credentials.setPasswordHash(saved.id, 'hash');
                await storage().sessions.save(session);
                throw new Error('boom');
            });

            await expect(failed).rejects.toThrow('boom');
            expect(await storage().credentials.findPasswordHash(saved.id)).toBeNull();
            expect(await storage().sessions.findByTokenHash(session.tokenHash)).toBeNull();
        });

        it('refuses a second account with the same email, even when nobody checked first', async () => {
            const email = `${newId()}@contract.test`;
            await storage().accounts.save(account(email));

            await expect(storage().accounts.save(account(email))).rejects.toMatchObject({ code: 'email_taken' });
        });
    },
);
