import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** 256-bit random, URL-safe token. This is the whole capability behind a private booking link. */
export function newAccessToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// Human-friendly reference for phone/desk conversations. Not a secret and grants no access.
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O/1/I/L
export function newReference(): string {
  const bytes = randomBytes(6);
  let out = '';
  for (const b of bytes) out += REF_ALPHABET[b % REF_ALPHABET.length];
  return `TK-${out}`;
}

/**
 * The token is stored hashed (for lookup) and encrypted (so an idempotent replay
 * of the same booking request can return the same private link). A copy of the
 * database without APP_SECRET cannot be turned into working links.
 */
export function encryptToken(token: string, secret: string): string {
  const key = createHash('sha256').update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

export function decryptToken(payload: string, secret: string): string {
  const [iv, tag, enc] = payload.split('.').map((p) => Buffer.from(p, 'base64url'));
  const key = createHash('sha256').update(secret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}
