import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { App } from '@buffcore/server';

/**
 * The status link's token is the entry's ID and a check made from it with the app's secret, so
 * nothing is stored for it, and the job that emails it reads only the ID. Anyone holding the link
 * sees that person's place and may take them off the list, as a sign-in link would.
 */
const check = (app: App, id: string) =>
  createHmac('sha256', app.env.APE_AUTH_SECRET)
    .update(`waitlist.status:${id}`)
    .digest('base64url')
    .slice(0, 22);

export const statusToken = (app: App, id: string) => `${id}.${check(app, id)}`;

/** The entry a token names, when its check holds; else null. */
export function entryIdOf(app: App, token: string): string | null {
  const [id, given, ...rest] = token.split('.');
  if (!id || !given || rest.length || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const expected = Buffer.from(check(app, id));
  const received = Buffer.from(given);
  return received.length === expected.length && timingSafeEqual(received, expected) ? id : null;
}

/** Letters and digits nobody misreads: a referral code is read aloud and typed. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A new referral code: 8 characters, about 40 bits. */
export const newReferralCode = () =>
  Array.from(randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join('');

/** `?src=` kept only as a short word (`newsletter`, `x-launch`): anything else is dropped. */
export function sourceOf(given: string | undefined): string | null {
  const word = given?.trim().toLowerCase();
  return word && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(word) ? word : null;
}

/** The launch page, in the app: the status link and the referral link both open it. */
export const statusLink = (app: App, id: string) =>
  `${app.env.APE_APP_URL}/waitlist?status=${statusToken(app, id)}`;

/** The link a person shares: the launch page with their referral code. */
export const referralLink = (app: App, code: string) =>
  `${app.env.APE_APP_URL}/waitlist?ref=${code}`;
