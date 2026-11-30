import { z } from 'zod';
import { DomainError } from '../../../../../shared/kernel/errors.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { SearchPosition } from '../../../application/ports.ts';

const positionSchema = z.tuple([z.string(), z.number().int().nonnegative(), z.string().min(1)]);

/**
 * A place in the results as the client carries it: an opaque string. The client gets it from one
 * page and gives it back to ask for the next; what is inside is nobody's business but ours.
 */
export function encodeCursor(position: SearchPosition): string {
    const { currency, amount, id } = position;
    return Buffer.from(JSON.stringify([currency, amount, id])).toString('base64url');
}

/** Reads a cursor back; anything that is not one of ours is a mistake of the caller. */
export function decodeCursor(cursor: string): SearchPosition {
    try {
        const [currency, amount, id] = positionSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
        return { currency, amount, id: asId<'Listing'>(id) };
    } catch {
        throw new DomainError('validation', 'invalid_request', 'The cursor is not one this service has given out');
    }
}
