import { AsyncLocalStorage } from 'node:async_hooks';
import type { LogFields } from '../../application/ports.ts';

const storage = new AsyncLocalStorage<LogFields>();

/** Fields that describe the whole unit of work: one request or one scheduler tick. */
export const logContext = {
    /** Runs the work with its own set of fields. */
    run<T>(fields: LogFields, work: () => T): T {
        return storage.run({ ...fields }, work);
    },
    /** Adds fields to the current unit of work; a no-op outside of one. */
    add(fields: LogFields): void {
        const current = storage.getStore();
        if (current) {
            Object.assign(current, fields);
        }
    },
    /** The fields of the current unit of work. */
    current(): LogFields {
        return storage.getStore() ?? {};
    },
};
