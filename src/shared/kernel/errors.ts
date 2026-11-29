export type ErrorKind = 'validation' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict';

/** The only error type the domain and the application layers throw. */
export class DomainError extends Error {
    constructor(
        readonly kind: ErrorKind,
        readonly code: string,
        message: string,
    ) {
        super(message);
        this.name = 'DomainError';
    }
}

/** Throws a `validation` error unless the condition holds. */
export function invariant(condition: unknown, code: string, message: string): asserts condition {
    if (!condition) {
        throw new DomainError('validation', code, message);
    }
}

/** The error for an aggregate that does not exist. */
export const notFound = (what: string, id: string) =>
    new DomainError('not_found', `${what.toLowerCase()}_not_found`, `${what} ${id} not found`);
/** The error for an actor who is known but not allowed to do this. */
export const forbidden = (message: string) => new DomainError('forbidden', 'forbidden', message);
/** The error for a caller who did not identify themselves. */
export const unauthorized = (message: string) => new DomainError('unauthorized', 'unauthorized', message);
/** The error for an action the current state does not allow. */
export const conflict = (code: string, message: string) => new DomainError('conflict', code, message);
