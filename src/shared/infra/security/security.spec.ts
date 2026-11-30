import { describe, expect, it } from 'vitest';
import { randomTokenMint } from './random_token_mint.ts';
import { scryptPasswordHasher } from './scrypt_password_hasher.ts';

describe('scrypt password hasher', () => {
    const hasher = scryptPasswordHasher(10);

    it('recognizes the password a hash was made from, and no other', async () => {
        const hash = await hasher.hash('correct horse battery');

        expect(await hasher.verify('correct horse battery', hash)).toBe(true);
        expect(await hasher.verify('correct horse batterx', hash)).toBe(false);
        expect(await hasher.verify('', hash)).toBe(false);
    });

    it('salts: the same password hashes differently every time', async () => {
        const [first, second] = [await hasher.hash('same password'), await hasher.hash('same password')];

        expect(first).not.toBe(second);
        expect(await hasher.verify('same password', second)).toBe(true);
    });

    it('never puts the password into the hash, and says how the hash was made', async () => {
        const hash = await hasher.hash('correct horse battery');

        expect(hash).toMatch(/^scrypt\$10\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
        expect(hash).not.toContain('correct');
    });

    it('still verifies a hash made with another cost: the cost travels with the hash', async () => {
        const made = await scryptPasswordHasher(11).hash('correct horse battery');

        expect(await hasher.verify('correct horse battery', made)).toBe(true);
    });

    it('matches nothing against a hash of a format it does not know', async () => {
        expect(await hasher.verify('anything', 'plain:anything')).toBe(false);
        expect(await hasher.verify('anything', '')).toBe(false);
    });
});

describe('token mint', () => {
    it('makes tokens that cannot be guessed and are safe to send in a header', () => {
        const tokens = Array.from({ length: 50 }, () => randomTokenMint.issue().token);

        expect(new Set(tokens).size).toBe(50);
        for (const token of tokens) {
            expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        }
    });

    it('stores a digest, from which the token cannot be read, and finds a token by it', () => {
        const { token, tokenHash } = randomTokenMint.issue();

        expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(tokenHash).not.toContain(token);
        expect(randomTokenMint.digest(token)).toBe(tokenHash);
        expect(randomTokenMint.digest(`${token}x`)).not.toBe(tokenHash);
    });
});
