import { invariant } from './errors.ts';

/** A calendar day, 'YYYY-MM-DD'. Strings compare in date order, and there is no time zone to get wrong. */
export type LocalDate = string;

const DAY_MS = 86_400_000;

/** The calendar day of a moment, in UTC. */
export const toLocalDate = (date: Date): LocalDate => date.toISOString().slice(0, 10);

/** Validates a calendar day; rejects days that do not exist, such as 2030-02-31. */
export function localDate(value: string): LocalDate {
    const parsed = new Date(`${value}T00:00:00Z`);
    invariant(
        /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime()) && toLocalDate(parsed) === value,
        'invalid_date',
        `'${value}' is not a calendar date in YYYY-MM-DD format`,
    );
    return value;
}

/** The same day of the month `months` later. */
export function addMonths(date: LocalDate, months: number): LocalDate {
    const result = new Date(`${date}T00:00:00Z`);
    result.setUTCMonth(result.getUTCMonth() + months);
    return toLocalDate(result);
}

/** A half-open range of days: `from` is the first night, `to` is the day of departure. */
export type DateRange = {
    readonly from: LocalDate;
    readonly to: LocalDate;
};

/** Builds a range that ends after it starts. */
export function dateRange(from: string, to: string): DateRange {
    const range = { from: localDate(from), to: localDate(to) };
    invariant(range.from < range.to, 'invalid_date_range', 'A date range must end after it starts');
    return range;
}

/** Half-open ranges: a departure day does not collide with an arrival on that day. */
export const overlaps = (a: DateRange, b: DateRange): boolean => a.from < b.to && b.from < a.to;

/** Whole days from one day to another; negative when `to` is earlier. */
export const daysBetween = (from: LocalDate, to: LocalDate): number =>
    Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The number of nights in the range. */
export const nights = (range: DateRange): number =>
    Math.round((Date.parse(range.to) - Date.parse(range.from)) / DAY_MS);
