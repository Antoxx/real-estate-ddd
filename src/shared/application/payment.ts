import { DomainError } from '../kernel/errors.ts';

/** The reasons a payer cannot be charged that trying again will not change. */
const REFUSALS = ['payment_declined', 'no_payment_method'];

/**
 * Waits for a charge and tells a refusal from a failure. A refusal is an answer: its code is
 * returned, and whoever waits for the money decides what follows. Null means paid. A failure,
 * when nobody knows what happened, stays an exception, to be tried again.
 */
export async function refusalOf(charge: Promise<void>): Promise<string | null> {
    try {
        await charge;
        return null;
    } catch (error) {
        if (error instanceof DomainError && REFUSALS.includes(error.code)) {
            return error.code;
        }
        throw error;
    }
}
