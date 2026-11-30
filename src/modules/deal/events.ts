/**
 * The events this module announces: the only thing another module may import besides `index.ts`.
 * A subscriber depends on these types, never on the module itself.
 */
export type {
    DealClosed,
    DealClosingFailed,
    DealPaymentDue,
    DealSigned,
    LeaseDatesNotNeeded,
    LeaseSigningFailed,
    LeaseSigningStarted,
} from './domain/events.ts';
