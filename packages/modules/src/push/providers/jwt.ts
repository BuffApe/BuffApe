import { createHash, createPrivateKey, type KeyObject, sign } from 'node:crypto';

/** The JSON Web Tokens FCM (RS256), APNs and web push (ES256) ask for, signed with `node:crypto` alone. */

const base64url = (data: string | Buffer) => Buffer.from(data).toString('base64url');

/**
 * Sign `header.claims` with a private key (PEM, or a key object): RS256 (RSA) or ES256 (P-256, the signature as
 * r‖s, as JWT wants it). A key that doesn't parse throws, with no part of the key in the message.
 */
export function signJwt(
  alg: 'RS256' | 'ES256',
  header: Record<string, string>,
  claims: Record<string, string | number>,
  pem: string | KeyObject,
): string {
  let key: KeyObject;
  try {
    key = typeof pem === 'string' ? createPrivateKey(pem) : pem;
  } catch {
    throw new Error("The private key isn't a valid PEM key");
  }
  const input = `${base64url(JSON.stringify({ alg, typ: 'JWT', ...header }))}.${base64url(JSON.stringify(claims))}`;
  const signature =
    alg === 'ES256'
      ? sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' })
      : sign('sha256', Buffer.from(input), key);
  return `${input}.${base64url(signature)}`;
}

/** A cache key for a set of credentials that holds no part of them. */
export const fingerprint = (...parts: string[]) =>
  createHash('sha256').update(parts.join('\0')).digest('hex');
