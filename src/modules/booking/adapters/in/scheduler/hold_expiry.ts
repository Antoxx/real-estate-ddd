import type { BookingUseCases } from '../../../application/index.ts';

/** A driving adapter like the HTTP router, only its trigger is a timer. Returns the stop function. */
export function startHoldExpiry(useCases: BookingUseCases, intervalSec: number): () => void {
    const timer = setInterval(() => {
        useCases.expireStaleHolds().catch((error) => console.error('Hold expiry failed', error));
    }, intervalSec * 1000);
    timer.unref();
    return () => clearInterval(timer);
}
