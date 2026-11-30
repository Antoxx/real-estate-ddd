import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { newId, type AccountId, type SessionId } from '../../../shared/kernel/ids.ts';

export type SessionSnapshot = {
    accountId: AccountId;
    /** A digest of the token. The token itself is given to the client once and never stored. */
    tokenHash: string;
    /** ISO timestamp. */
    expiresAt: string;
    /** ISO timestamp of the logout; null while the session was not ended on purpose. */
    revokedAt: string | null;
} & Snapshot<SessionId>;

/**
 * A proof that somebody logged in as an account: a token is good until its session expires or
 * is revoked. A session is a record, not a statement inside the token, so a logout takes effect
 * at once.
 */
export class Session extends AggregateRoot<SessionId> {
    #revokedAt: string | null;

    private constructor(
        id: SessionId,
        version: number,
        readonly accountId: AccountId,
        readonly tokenHash: string,
        readonly expiresAt: string,
        revokedAt: string | null,
    ) {
        super(id, version);
        this.#revokedAt = revokedAt;
    }

    /** Opens a session that lasts `ttlHour` hours from now. */
    static open(input: { accountId: AccountId; tokenHash: string; now: Date; ttlHour: number }): Session {
        const expiresAt = new Date(input.now.getTime() + input.ttlHour * 3_600_000).toISOString();
        return new Session(newId(), 0, input.accountId, input.tokenHash, expiresAt, null);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: SessionSnapshot): Session {
        return new Session(s.id, s.version, s.accountId, s.tokenHash, s.expiresAt, s.revokedAt);
    }

    /** Whether the token of this session still proves anything. */
    isActive(now: Date): boolean {
        return this.#revokedAt === null && now.toISOString() < this.expiresAt;
    }

    /** Ends the session on purpose. Ending it twice changes nothing. */
    revoke(now: Date): void {
        this.#revokedAt ??= now.toISOString();
    }

    /** The plain-data form that repositories store. It is never sent to a client. */
    toSnapshot(): SessionSnapshot {
        return {
            id: this.id,
            version: this.version,
            accountId: this.accountId,
            tokenHash: this.tokenHash,
            expiresAt: this.expiresAt,
            revokedAt: this.#revokedAt,
        };
    }
}
