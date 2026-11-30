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

/** A whole percent of an amount, rounded down to a minor unit: nobody is paid a fraction of a kopeck. */
export function percentOf(value: Money, percent: number): Money {
    invariant(Number.isInteger(percent) && percent >= 0 && percent <= 100, 'invalid_percent', 'A percent is 0 to 100');
    return money(Math.floor((value.amount * percent) / 100), value.currency);
}

/** No money in the given currency. */
export const nothing = (currency: string): Money => money(0, currency);
