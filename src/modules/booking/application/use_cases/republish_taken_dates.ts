import type { BookingContext } from '../ports.ts';

/**
 * Announces every taken date of every calendar once more. Nothing changes in this context; it is
 * for subscribers that keep their own picture of the calendars and had to start it over.
 * A subscriber already gets an event more than once now and then, so this breaks no promise.
 * Returns how many entries were announced.
 */
export const republishTakenDates = (ctx: BookingContext) => (): Promise<number> =>
    ctx.uow.run(async () => {
        let announced = 0;
        for (const calendar of await ctx.calendars.findAll()) {
            calendar.restate();
            const events = calendar.pullEvents();
            await ctx.events.publish(events);
            announced += events.length;
        }
        return announced;
    });
