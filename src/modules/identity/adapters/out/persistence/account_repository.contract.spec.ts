import { expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { newId } from '../../../../../shared/kernel/ids.ts';
import { Account } from '../../../domain/account.ts';
import { inMemoryIdentityPersistence } from './in_memory.ts';
import { identitySchema } from './postgres_schema.ts';
import { postgresIdentityPersistence } from './postgres.ts';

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

        it('refuses a second account with the same email, even when nobody checked first', async () => {
            const email = `${newId()}@contract.test`;
            await storage().accounts.save(account(email));

            await expect(storage().accounts.save(account(email))).rejects.toMatchObject({ code: 'email_taken' });
        });
    },
);
