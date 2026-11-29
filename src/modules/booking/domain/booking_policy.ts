export type BookingMode = 'instant' | 'request';

/** How a booking starts. The owner picks the mode for each listing. */
export type BookingPolicy = {
    readonly initialStatus: 'requested' | 'confirmed';
    /** When the dates stop being held if the owner does not answer; null when nothing waits. */
    holdExpiresAt(now: Date): Date | null;
};

const INSTANT_BOOKING: BookingPolicy = { initialStatus: 'confirmed', holdExpiresAt: () => null };

const onRequest = (holdTtlHour: number): BookingPolicy => ({
    initialStatus: 'requested',
    holdExpiresAt: (now) => new Date(now.getTime() + holdTtlHour * 3_600_000),
});

/** Picks the policy for the booking mode the owner chose for the listing. */
export const bookingPolicyFor = (mode: BookingMode, holdTtlHour: number): BookingPolicy =>
    mode === 'instant' ? INSTANT_BOOKING : onRequest(holdTtlHour);
