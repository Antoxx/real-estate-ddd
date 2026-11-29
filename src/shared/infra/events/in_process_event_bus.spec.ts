import { describe, expect, it } from 'vitest';
import { createInProcessEventBus } from './in_process_event_bus.ts';

type Signed = { type: 'deal.signed'; dealId: string };

describe('in-process event bus', () => {
    it('delivers an event to every subscriber of its type, in the order of subscription', async () => {
        const bus = createInProcessEventBus();
        const seen: string[] = [];
        bus.subscribe<Signed>('deal.signed', async (event) => void seen.push(`first:${event.dealId}`));
        bus.subscribe<Signed>('deal.signed', async (event) => void seen.push(`second:${event.dealId}`));
        bus.subscribe('deal.closed', async () => void seen.push('other'));

        await bus.publish([{ type: 'deal.signed', dealId: 'd1' } as Signed]);

        expect(seen).toEqual(['first:d1', 'second:d1']);
    });

    it('fails the publisher when a subscriber fails, and stops the delivery', async () => {
        const bus = createInProcessEventBus();
        const seen: string[] = [];
        bus.subscribe('deal.signed', async () => {
            throw new Error('dates unavailable');
        });
        bus.subscribe('deal.signed', async () => void seen.push('second'));

        await expect(bus.publish([{ type: 'deal.signed' }])).rejects.toThrow('dates unavailable');
        expect(seen).toEqual([]);
    });
});
