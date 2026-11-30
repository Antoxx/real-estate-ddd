import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;

/**
 * Tokens are 256 random bits, so there is nothing to guess and no need for a slow hash: a plain
 * SHA-256 digest is enough to keep a stolen table of sessions from being usable as tokens.
 */
export const randomTokenMint = {
    /** A new token and the digest to store instead of it. */
    issue(): { token: string; tokenHash: string } {
        const token = randomBytes(TOKEN_BYTES).toString('base64url');
        return { token, tokenHash: randomTokenMint.digest(token) };
    },
    /** The digest a token is stored and looked up by. */
    digest(token: string): string {
        return createHash('sha256').update(token).digest('hex');
    },
};
