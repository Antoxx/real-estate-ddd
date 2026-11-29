/**
 * The events this module announces: the only thing another module may import besides `index.ts`.
 * A subscriber depends on these types, never on the module itself.
 */
export type { DatesReleased, DatesTaken } from './domain/events.ts';
