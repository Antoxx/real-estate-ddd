import type { AccountId } from '../kernel/ids.ts';

/** Who performs a use case. Comes from the inbound adapter. */
export type Actor = {
    readonly accountId: AccountId;
};

export type Clock = {
    now(): Date;
};

/**
 * A transaction boundary. Everything the callback saves is committed together or not at all,
 * as far as the persistence adapter can guarantee it. A nested call joins the outer one.
 */
export type UnitOfWork = {
    run<T>(work: () => Promise<T>): Promise<T>;
};
