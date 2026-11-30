import { sha256 } from '@noble/hashes/sha2.js';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/**
 * PKCE (RFC 7636, S256) for a phone's provider sign-in: a random verifier the app keeps in memory,
 * and the challenge it starts with, `base64url(sha256(verifier))`. Only the verifier redeems the
 * one-time code the sign-in comes back with, so another app that catches the return can't.
 */
export function pkce(): { verifier: string; challenge: string } {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(sha256(new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}
