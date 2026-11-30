import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const BLOCK_SIZE = 8;
/** The first field of a stored hash: it tells the hashes of this adapter from any other. */
const FORMAT = 'scrypt';

const derive = (password: string, salt: Buffer, costLog2: number): Promise<Buffer> =>
    new Promise((resolve, reject) => {
        const cost = 2 ** costLog2;
        // The memory scrypt needs grows with the cost; Node refuses to start above `maxmem`.
        const options = { N: cost, r: BLOCK_SIZE, p: 1, maxmem: 256 * cost * BLOCK_SIZE };
        scrypt(password, salt, KEY_LENGTH, options, (error, key) => (error ? reject(error) : resolve(key)));
    });

/**
 * Hashes passwords with scrypt: slow and memory-hungry on purpose, so that a stolen table of
 * hashes cannot be guessed through quickly. Each hash carries its own salt and its own cost, so
 * the cost can be raised later without breaking the hashes that exist.
 */
export function scryptPasswordHasher(costLog2: number) {
    return {
        /** A string of the form `scrypt$<cost>$<salt>$<key>`. */
        async hash(password: string): Promise<string> {
            const salt = randomBytes(SALT_LENGTH);
            const key = await derive(password, salt, costLog2);
            return [FORMAT, costLog2, salt.toString('base64url'), key.toString('base64url')].join('$');
        },
        /** Whether the password is the one the hash was made from. A hash of another format never matches. */
        async verify(password: string, passwordHash: string): Promise<boolean> {
            const [format, cost, salt, key] = passwordHash.split('$');
            if (format !== FORMAT || !cost || !salt || !key) {
                return false;
            }
            const expected = Buffer.from(key, 'base64url');
            const actual = await derive(password, Buffer.from(salt, 'base64url'), Number(cost));
            return actual.length === expected.length && timingSafeEqual(actual, expected);
        },
    };
}
