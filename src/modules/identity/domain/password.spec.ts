import { describe, expect, it } from 'vitest';
import { assertAcceptablePassword } from './password.ts';

describe('password', () => {
    it('is acceptable from ten characters, whatever they are', () => {
        expect(() => assertAcceptablePassword('aaaaaaaaaa')).not.toThrow();
        expect(() => assertAcceptablePassword('пароль из букв')).not.toThrow();
    });

    it('is refused when shorter, however clever', () => {
        expect(() => assertAcceptablePassword('P@ssw0rd!')).toThrow(/10 to 200 characters/);
        expect(() => assertAcceptablePassword('')).toThrow();
    });

    it('is refused when it is long enough to be a burden to hash', () => {
        expect(() => assertAcceptablePassword('a'.repeat(200))).not.toThrow();
        expect(() => assertAcceptablePassword('a'.repeat(201))).toThrow();
    });
});
