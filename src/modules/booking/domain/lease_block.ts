import type { DateRange } from '../../../shared/kernel/dates.ts';
import type { PropertyId } from '../../../shared/kernel/ids.ts';
import type { Calendar } from './calendar.ts';
import type { LeaseDatesBlocked, LeaseDatesRefused } from './events.ts';

/**
 * Domain service. A lease takes a property out of short-term booking as a whole, and a property
 * may have several calendars. The term is blocked on all of them or on none: a property that is
 * half blocked would still be offered to guests.
 */

export type LeaseRequest = {
    propertyId: PropertyId;
    /** The reference of whoever asks; the dates are given back under it. */
    ref: string;
    range: DateRange;
};

/**
 * Blocks the term on every calendar, or changes nothing and says why. A stay that was promised
 * to a guest wins over a lease that is being signed. The outcome is a fact to be published.
 *
 * Asking twice is safe: a calendar that already holds the block is left alone.
 */
export function blockForLease(
    calendarsOfProperty: readonly Calendar[],
    lease: LeaseRequest,
    now: Date,
): LeaseDatesBlocked | LeaseDatesRefused {
    const { propertyId, ref, range } = lease;
    const unblocked = calendarsOfProperty.filter((calendar) => !calendar.has(ref));
    if (unblocked.some((calendar) => !calendar.isFree(range, now))) {
        return { type: 'booking.lease_dates_refused', propertyId, ref, reason: 'dates_unavailable' };
    }
    for (const calendar of unblocked) {
        calendar.reserve({ ref, kind: 'block', range, expiresAt: null }, now);
    }
    return { type: 'booking.lease_dates_blocked', propertyId, ref };
}

/** Gives the term back on every calendar that holds it; a calendar that does not is left alone. */
export function releaseLeaseBlock(calendarsOfProperty: readonly Calendar[], ref: string): void {
    for (const calendar of calendarsOfProperty) {
        calendar.release(ref);
    }
}
