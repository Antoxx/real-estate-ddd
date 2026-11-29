/**
 * A fact that already happened in the domain, named in the past tense: `deal.signed`.
 * Plain immutable data: an event must survive JSON, like a snapshot does.
 */
export type DomainEvent = {
    readonly type: string;
};
