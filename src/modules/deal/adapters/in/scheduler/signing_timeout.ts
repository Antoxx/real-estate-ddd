import { randomUUID } from 'node:crypto';
import type { Logger } from '../../../../../shared/application/ports.ts';
import { logContext } from '../../../../../shared/infra/logging/log_context.ts';
import type { DealUseCases } from '../../../application/index.ts';

/** A driving adapter whose trigger is a timer: gives up the leases that wait too long. Returns the stop function. */
export function startSigningTimeout(useCases: DealUseCases, intervalSec: number, logger: Logger): () => void {
    const timer = setInterval(() => {
        logContext.run({ requestId: randomUUID() }, () => {
            useCases
                .giveUpStuckSignings()
                .then((count) => {
                    if (count > 0) {
                        // A lease that timed out means an answer of the saga was lost or is very late.
                        logger.warning('Stuck lease signings given up', { count });
                    }
                })
                .catch((error: unknown) => logger.error('Signing timeout sweep failed', { error }));
        });
    }, intervalSec * 1000);
    timer.unref();
    return () => clearInterval(timer);
}
