import { base32Decode, base32Encode, deriveKey, hashRecoveryCode, hotp, newRecoveryCodes, newTotpSecret, open, otpauthUrl, seal, stepAt, verifyTotp } from './totp';

// RFC 6238 appendix B test secret ("12345678901234567890"), SHA-1.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it('matches the RFC 6238 / RFC 4226 test vectors', () => {
    expect(hotp(Buffer.from('12345678901234567890'), 0)).toBe('755224');
    expect(hotp(Buffer.from('12345678901234567890'), 1)).toBe('287082');
    // T = 59 s → 94287082 (8 digits) → last 6 digits.
    expect(verifyTotp(RFC_SECRET, '287082', 59_000)).toBe(1);
    // T = 1111111109 → 07081804
    expect(verifyTotp(RFC_SECRET, '081804', 1_111_111_109_000)).toBe(stepAt(1_111_111_109_000));
  });

  it('accepts ±1 step of drift only, and only 6 digits', () => {
    const s = newTotpSecret();
    const now = 1_800_000_000_000;
    const code = hotp(base32Decode(s), stepAt(now) + 1);
    expect(verifyTotp(s, code, now)).toBe(stepAt(now) + 1);
    expect(verifyTotp(s, hotp(base32Decode(s), stepAt(now) + 3), now)).toBeNull();
    expect(verifyTotp(s, '12345', now)).toBeNull();
    expect(verifyTotp(s, 'abcdef', now)).toBeNull();
  });

  it('round-trips base32 and builds an otpauth URL', () => {
    const buf = Buffer.from([0, 1, 2, 250, 255, 7, 8]);
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
    expect(otpauthUrl('ABC', 'admin@x.ma')).toBe('otpauth://totp/ALO%20CAMIO%3Aadmin%40x.ma?secret=ABC&issuer=ALO%20CAMIO&algorithm=SHA1&digits=6&period=30');
  });

  it('seals secrets with AES-GCM; tampering or a wrong key fails', () => {
    const key = deriveKey('a-long-key-material-for-tests-0123456789');
    const sealed = seal(key, 'JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(open(key, sealed)).toBe('JBSWY3DPEHPK3PXP');
    expect(() => open(deriveKey('another-key-material-for-tests-012345'), sealed)).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => open(key, parts.join('.'))).toThrow();
  });

  it('recovery codes are unique, and hashing ignores case and separators', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(hashRecoveryCode(codes[0]!.toUpperCase().replace('-', ' '))).toBe(hashRecoveryCode(codes[0]!));
  });
});
