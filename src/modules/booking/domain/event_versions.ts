import type { EventHistory, StoredEvent } from '../../../shared/kernel/domain_event.ts';

/**
 * The events of this context whose shape has changed. An event that is not here has had one
 * shape only.
 */

/** ISO 4217 for "no currency": the amount is zero, and nobody knows in what. */
const NO_CURRENCY = 'XXX';

/**
 * A stay cancelled before refunds existed carried no refund: nothing was decided for it, so
 * nothing is owed. An event that already has a refund keeps it: messages stored before versions
 * existed count as version 1 whatever their shape.
 */
const withRefund = (event: StoredEvent): StoredEvent => ({
    ...event,
    refund: event.refund ?? { amount: 0, currency: NO_CURRENCY },
});

export const bookingEventHistories: readonly EventHistory[] = [
    { type: 'booking.cancelled', version: 2, upcasts: { 1: withRefund } },
];
