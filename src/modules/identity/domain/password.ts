import { invariant } from '../../../shared/kernel/errors.ts';

/** Shorter than this, a password is guessed too easily whatever it is made of. */
export const MIN_PASSWORD_LENGTH = 10;
/** A bound for the work a single request can ask of the hashing function. */
export const MAX_PASSWORD_LENGTH = 200;

/**
 * Length is the only rule: it is what makes a password hard to guess. Rules about digits and
 * symbols push people to predictable patterns and are not asked for.
 */
export function assertAcceptablePassword(password: string): void {
    invariant(
        password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH,
        'weak_password',
        `A password is ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters long`,
    );
}
