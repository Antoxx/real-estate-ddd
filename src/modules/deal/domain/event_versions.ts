import type { EventHistory, StoredEvent } from '../../../shared/kernel/domain_event.ts';

/**
 * The events of this context whose shape has changed. An event that is not here has had one
 * shape only. A new field is not always a new version: it is one when a subscriber cannot do
 * without it.
 */

/**
 * Before attempts to sign were numbered, the events of the lease signing saga had no reference of
 * their own and the dates were reserved under the bare id of the deal, which reads as attempt 0.
 *
 * Messages stored before versions existed count as version 1 whatever their shape, so the step
 * keeps a reference that is already there.
 */
const withReservationRef = (event: StoredEvent): StoredEvent => ({
    ...event,
    reservationRef: event.reservationRef ?? event.dealId,
});

export const dealEventHistories: readonly EventHistory[] = [
    { type: 'deal.lease_signing_started', version: 2, upcasts: { 1: withReservationRef } },
    { type: 'deal.lease_signing_failed', version: 2, upcasts: { 1: withReservationRef } },
    { type: 'deal.lease_dates_not_needed', version: 2, upcasts: { 1: withReservationRef } },
];
