/**
 * The events this module announces: the only thing another module may import besides `index.ts`.
 * A subscriber depends on these types, never on the module itself.
 */
export type {
    BookingCancelled,
    BookingConfirmed,
    BookingExpired,
    BookingRejected,
    BookingRequested,
    CancelledBy,
    DatesReleased,
    DatesTaken,
    LeaseDatesBlocked,
    LeaseDatesRefused,
} from './domain/events.ts';
