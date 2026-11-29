import { invariant } from './errors.ts';

/** An amount in minor units (kopecks, cents). */
export type Money = {
    readonly amount: number;
    readonly currency: string;
};

/** Builds an amount; refuses fractions of a minor unit and unknown currency formats. */
export function money(amount: number, currency: string): Money {
    invariant(
        Number.isSafeInteger(amount) && amount >= 0,
        'invalid_money',
        'Amount must be a non-negative integer of minor units',
    );
    invariant(/^[A-Z]{3}$/.test(currency), 'invalid_money', 'Currency must be a three-letter ISO code');
    return { amount, currency };
}

/** Multiplies an amount by an integer factor, for example nights by a nightly rate. */
export const multiply = (value: Money, factor: number): Money => money(value.amount * factor, value.currency);
