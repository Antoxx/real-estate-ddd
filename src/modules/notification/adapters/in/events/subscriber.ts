import type { Delivery } from '../../../../../shared/application/ports.ts';

/** The name the deliveries of this module are tracked under in the outbox. It must not change. */
export const SUBSCRIBER = 'notification';

/**
 * One delivery sends one notification, so the id of the delivery names the notification:
 * a retry repeats the key, another event or another attempt of a saga gets a key of its own.
 */
export const idempotencyKeyOf = (delivery: Delivery): string => `${SUBSCRIBER}:${delivery.id}`;
