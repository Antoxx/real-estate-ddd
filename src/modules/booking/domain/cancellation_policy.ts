import { nothing, percentOf, type Money } from '../../../shared/kernel/money.ts';
import type { CancelledBy } from './events.ts';

/**
 * How much of a paid stay goes back to the guest when it is called off.
 *
 * The side that breaks the promise bears the cost. When the host cancels, or the property is
 * sold, the guest did nothing wrong and gets everything back. When the guest cancels, the later
 * it happens, the harder it is for the host to find another guest, and the less is returned.
 */

/** A guest who cancels this many days before the arrival or earlier gets everything back. */
export const FULL_REFUND_DAYS = 7;
/** A guest who cancels this many days before the arrival or earlier gets a part back. */
export const PARTIAL_REFUND_DAYS = 2;
export const PARTIAL_REFUND_PERCENT = 50;

export type Cancellation = {
    /** What the guest has paid for the stay; nothing for a request that was not confirmed yet. */
    paid: Money;
    by: CancelledBy;
    /** Whole days from the day of the cancellation to the arrival; zero or less once the stay has begun. */
    daysBeforeArrival: number;
};

/** The amount to return to the guest. */
export function refundFor({ paid, by, daysBeforeArrival }: Cancellation): Money {
    if (by !== 'guest' || daysBeforeArrival >= FULL_REFUND_DAYS) {
        return paid;
    }
    if (daysBeforeArrival >= PARTIAL_REFUND_DAYS) {
        return percentOf(paid, PARTIAL_REFUND_PERCENT);
    }
    return nothing(paid.currency);
}
