import type { Clock, UnitOfWork } from '../../../shared/application/ports.ts';
import type { AccountId } from '../../../shared/kernel/ids.ts';
import type { Account } from '../domain/account.ts';
import type { Session } from '../domain/session.ts';

export type AccountRepository = {
    save(account: Account): Promise<void>;
    findById(id: AccountId): Promise<Account | null>;
    findByEmail(email: string): Promise<Account | null>;
};

/**
 * Where password hashes are kept: apart from accounts, so that a hash can never ride along with
 * an account to somewhere it should not be.
 */
export type CredentialStore = {
    setPasswordHash(accountId: AccountId, passwordHash: string): Promise<void>;
    findPasswordHash(accountId: AccountId): Promise<string | null>;
};

export type SessionRepository = {
    save(session: Session): Promise<void>;
    findByTokenHash(tokenHash: string): Promise<Session | null>;
};

/** Turns a password into something that is safe to store and slow to guess from. */
export type PasswordHasher = {
    hash(password: string): Promise<string>;
    verify(password: string, passwordHash: string): Promise<boolean>;
};

/** Makes the secrets that prove a login. */
export type TokenMint = {
    /** A new random token and the digest to store instead of it. */
    issue(): { token: string; tokenHash: string };
    digest(token: string): string;
};

export type IdentityContext = {
    accounts: AccountRepository;
    credentials: CredentialStore;
    sessions: SessionRepository;
    hasher: PasswordHasher;
    tokens: TokenMint;
    clock: Clock;
    uow: UnitOfWork;
    sessionTtlHour: number;
};
