import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { conflict, forbidden, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type AgencyId } from '../../../shared/kernel/ids.ts';

export type AgencySnapshot = {
    name: string;
    directorId: AccountId;
    agentIds: AccountId[];
} & Snapshot<AgencyId>;

/** A real estate agency: a director and the agents who act on behalf of property owners. */
export class Agency extends AggregateRoot<AgencyId> {
    readonly #agentIds: AccountId[];

    private constructor(
        id: AgencyId,
        version: number,
        readonly name: string,
        readonly directorId: AccountId,
        agentIds: AccountId[],
    ) {
        super(id, version);
        this.#agentIds = agentIds;
    }

    /** The director is the first agent. */
    static found(input: { name: string; directorId: AccountId }): Agency {
        const name = input.name.trim();
        invariant(name.length > 0, 'invalid_agency', 'Agency name must not be empty');
        return new Agency(newId(), 0, name, input.directorId, [input.directorId]);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: AgencySnapshot): Agency {
        return new Agency(s.id, s.version, s.name, s.directorId, [...s.agentIds]);
    }

    /** Only the director adds agents, and an account joins an agency once. */
    addAgent(by: AccountId, agentId: AccountId): void {
        if (by !== this.directorId) {
            throw forbidden('Only the director adds agents');
        }
        if (this.hasAgent(agentId)) {
            throw conflict('already_agent', 'This account is already an agent');
        }
        this.#agentIds.push(agentId);
    }

    /** Whether the account acts on behalf of this agency. */
    hasAgent(accountId: AccountId): boolean {
        return this.#agentIds.includes(accountId);
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): AgencySnapshot {
        return {
            id: this.id,
            version: this.version,
            name: this.name,
            directorId: this.directorId,
            agentIds: [...this.#agentIds],
        };
    }
}
