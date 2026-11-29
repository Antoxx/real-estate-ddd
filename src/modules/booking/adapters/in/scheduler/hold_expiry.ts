import { randomUUID } from 'node:crypto';
import type { Logger } from '../../../../../shared/application/ports.ts';
import { logContext } from '../../../../../shared/infra/logging/log_context.ts';
import type { BookingUseCases } from '../../../application/index.ts';

/** A driving adapter like the HTTP router, only its trigger is a timer. Returns the stop function. */
export function startHoldExpiry(useCases: BookingUseCases, intervalSec: number, logger: Logger): () => void {
    const timer = setInterval(() => {
        // A tick is a unit of work of its own, so its records share an id like those of a request.
        logContext.run({ requestId: randomUUID() }, () => {
            useCases
                .expireStaleHolds()
                .then((count) => {
                    if (count > 0) {
                        logger.info('Stale holds expired', { count });
                    }
                })
                .catch((error: unknown) => logger.error('Hold expiry failed', { error }));
        });
    }, intervalSec * 1000);
    timer.unref();
    return () => clearInterval(timer);
}
