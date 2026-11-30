import type { Clock, EventPublisher, UnitOfWork } from '../../../shared/application/ports.ts';
import type { AccountId, BookingId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { BookingMode } from '../domain/booking_policy.ts';
import type { Booking } from '../domain/booking.ts';
import type { Calendar } from '../domain/calendar.ts';

export type BookingRepository = {
    save(booking: Booking): Promise<void>;
    findById(id: BookingId): Promise<Booking | null>;
    /** Requested bookings whose hold ended at or before `now`. */
    findExpiredHolds(now: Date): Promise<Booking[]>;
    /** Requested and confirmed bookings of a listing. */
    findActiveByListing(listingId: ListingId): Promise<Booking[]>;
};

export type CalendarRepository = {
    /** Never null: a listing nobody booked yet has an empty calendar. */
    get(listingId: ListingId): Promise<Calendar>;
    save(calendar: Calendar): Promise<void>;
    /** Every calendar that was ever saved. */
    findAll(): Promise<Calendar[]>;
};

/** A listing as the booking context sees it: only what a stay needs. */
export type BookableListing = {
    id: ListingId;
    nightlyRate: Money;
    minNights: number;
    bookingMode: BookingMode;
};

export type ListingCatalog = {
    /** Null unless the listing is a published short-term offer. */
    findBookable(listingId: ListingId): Promise<BookableListing | null>;
    /** Every short-term listing of a property, whatever its status. */
    listShortTermByProperty(propertyId: PropertyId): Promise<{ id: ListingId; isClosed: boolean }[]>;
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
};

export type PaymentGateway = {
    charge(charge: { payerId: AccountId; amount: Money; reference: string }): Promise<void>;
    /** Must pay a refund once per `idempotencyKey`, however many times it is asked. */
    refund(refund: { payeeId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void>;
};

export type BookingContext = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listings: ListingCatalog;
    payments: PaymentGateway;
    events: EventPublisher;
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
};
