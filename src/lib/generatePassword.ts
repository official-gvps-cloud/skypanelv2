const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SPECIAL = '!@#$%^&*()-_=+[]{};:,.?';
const ALL = UPPER + LOWER + DIGITS;

function secureRandomIndex(maxExclusive: number): number {
  const cryptoObj = typeof globalThis !== 'undefined' && globalThis.crypto ? globalThis.crypto : null;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto getRandomValues is not available in this context');
  }
  const maxU8 = 256;
  const limit = maxU8 - (maxU8 % maxExclusive);
  const buf = new Uint8Array(1);
  let x = 0;
  do {
    cryptoObj.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % maxExclusive;
}

function pick(charset: string, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(charset[secureRandomIndex(charset.length)]);
  }
  return out;
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = secureRandomIndex(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generatePassword(length = 16): string {
  if (length < 8) {
    throw new Error('generatePassword: length must be at least 8 to satisfy the validator');
  }
  const required = [
    ...pick(UPPER, 1),
    ...pick(LOWER, 1),
    ...pick(DIGITS, 1),
  ];
  const rest = pick(ALL, length - required.length);
  return shuffle([...required, ...rest]).join('');
}

// Enhance PostgreSQL requires one lowercase, one uppercase, one number,
// one special character, and a 10-character minimum.
export function generatePasswordWithSpecial(length = 16): string {
  if (length < 10) {
    throw new Error('generatePasswordWithSpecial: length must be at least 10');
  }
  const all = ALL + SPECIAL;
  const required = [
    ...pick(LOWER, 1),
    ...pick(UPPER, 1),
    ...pick(DIGITS, 1),
    ...pick(SPECIAL, 1),
  ];
  const rest = pick(all, length - required.length);
  return shuffle([...required, ...rest]).join('');
}
