import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DatesReleased, DatesTaken } from '../../../../booking/events.ts';
import type { ListingUseCases } from '../../../application/index.ts';

/** Keeps the busy dates of the search read model in step with the calendars of the booking context. */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: ListingUseCases): void {
    events.subscribe<DatesTaken>('booking.dates_taken', (event) =>
        useCases.markDatesBusy({ listingId: event.listingId, ref: event.ref, range: event.range }),
    );
    events.subscribe<DatesReleased>('booking.dates_released', (event) =>
        useCases.markDatesFree(event.listingId, event.ref),
    );
}
