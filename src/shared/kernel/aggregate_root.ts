import type { DomainEvent } from './domain_event.ts';

/**
 * Base class of every aggregate. `version` is the optimistic lock:
 * a repository refuses to save an aggregate whose version is older than the stored one.
 */
export abstract class AggregateRoot<TId extends string> {
    #version: number;

    #events: DomainEvent[] = [];

    protected constructor(
        readonly id: TId,
        version: number,
    ) {
        this.#version = version;
    }

    get version(): number {
        return this.#version;
    }

    /** Remembers a fact that a method of the aggregate has just made true. */
    protected record(event: DomainEvent): void {
        this.#events.push(event);
    }

    /** Hands the recorded events over, once: the use case publishes them after the save. */
    pullEvents(): DomainEvent[] {
        const events = this.#events;
        this.#events = [];
        return events;
    }

    /** A repository calls this after a successful save. */
    markSaved(): void {
        this.#version += 1;
    }
}

/** The plain-data form of an aggregate: what a repository stores and what a use case returns. */
export type Snapshot<TId extends string = string> = {
    id: TId;
    version: number;
};
