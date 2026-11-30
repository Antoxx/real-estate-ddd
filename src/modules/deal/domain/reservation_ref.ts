import { asId, type DealId } from '../../../shared/kernel/ids.ts';

/**
 * The name of one attempt to sign a lease: the deal and the number of the attempt. Everything
 * the lease signing saga sends carries it, so an answer or a compensation that belongs to an
 * earlier attempt cannot be taken for one of the current attempt.
 */
export const reservationRef = (dealId: DealId, attempt: number): string => `${dealId}:${attempt}`;

/** Reads a reference back. One without a number belongs to the time before attempts were numbered. */
export function parseReservationRef(ref: string): { dealId: DealId; attempt: number } {
    const [dealId = '', attempt = '0'] = ref.split(':');
    return { dealId: asId<'Deal'>(dealId), attempt: Number(attempt) };
}
