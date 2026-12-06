import { z } from 'zod';
import { zLocale } from '../common.ts';
import { route } from '../route.ts';
import { OUTSIDE_PROVIDERS } from './identity-outside.ts';

/** A password's shortest length, everywhere one is set. */
export const PASSWORD_MIN_LENGTH = 10;

/** Wrong passwords for one address before password sign-in pauses for it, and for how long. */
export const PASSWORD_TRIES = 5;
export const PASSWORD_LOCK_MINUTES = 15;

/**
 * The sign-in providers BuffCore offers besides email (E2), as their Admin › Services keys. Google
 * is offered only beside Apple (App Store review guideline 4.8).
 */
export const SIGN_IN_PROVIDERS = ['apple', 'google'] as const;
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number];

/**
 * Sign up: a member and their account. The email gets a code to check it. An address that already
 * has an account gets the same answer, and an email to sign in instead. Without a password (the
 * product lists `email-code`), the code signs in (`next: 'sign-in-code'`), which confirms the
 * address; a known address gets a code that signs in to its account.
 */
export const signUp = route({
  method: 'POST',
  path: '/v1/sign-up',
  access: 'public',
  body: z.object({
    name: z.string().trim().min(1).max(120),
    email: z.email().max(254),
    /** Left out to sign up by emailed code (with `email-code`); needed without it. */
    password: z.string().min(PASSWORD_MIN_LENGTH).max(128).optional(),
    locale: zLocale.optional(),
    /** The bot check's answer (Turnstile's token), while `signInOptions` names a bot check. */
    check: z.string().max(4096).optional(),
  }),
  response: z.object({ ok: z.literal(true), next: z.enum(['verify-email', 'sign-in-code']) }),
  name: 'sign_up',
  description:
    'Create a member and their account; a code is emailed to check the address, or, without a password, to sign in. Refused when the bot check fails, when the password shows up in known leaks and the product refuses those, or when a password is given or missing against the sign-in methods.',
  closedBecause: "Signing in is a person's",
});

/** How the app's sign-in and sign-up are offered right now. */
export const SignInOptions = z.object({
  /** The providers the Owner turned on in Admin › Services, Apple first. */
  providers: z.array(z.enum(SIGN_IN_PROVIDERS)),
  /**
   * The outside providers on (`OUTSIDE_PROVIDERS`): listed in `signIn.methods` and turned on in
   * Admin › Services. Started like Apple's and Google's.
   */
  outside: z.array(z.enum(OUTSIDE_PROVIDERS)).optional(),
  /** The bot check sign-up asks for, with the key its widget needs; null when there is none. */
  botCheck: z.object({ kind: z.literal('turnstile'), siteKey: z.string() }).nullable(),
  /** A new password found in known leaks: refused, told, or not checked (`signIn.leakedPasswords`). */
  leakedPasswords: z.enum(['refuse', 'warn', 'off']),
});
export type SignInOptions = z.infer<typeof SignInOptions>;

export const getSignInOptions = route({
  method: 'GET',
  path: '/v1/sign-in/options',
  access: 'public',
  response: SignInOptions,
  name: 'get_sign_in_options',
  description:
    'The providers offered on sign-in and sign-up, the bot check sign-up asks for, and what a new password found in known leaks meets.',
  closedBecause: "Signing in is a person's",
});

/**
 * The leaked passwords' hashes that start with `prefix`, the first 5 hex characters of a new
 * password's SHA-1 (k-anonymity): the suffixes, the other 35 characters, uppercase. The screen
 * matches its own, so the password never leaves the device. Empty when the product's mode is `off`
 * or the leaks can't be read now.
 */
export const getPasswordLeaks = route({
  method: 'GET',
  path: '/v1/sign-in/leaks/:prefix',
  access: 'public',
  params: z.object({ prefix: z.string().regex(/^[0-9a-f]{5}$/i) }),
  response: z.object({ suffixes: z.array(z.string()) }),
  limit: { tries: 60, seconds: 600 },
  name: 'get_password_leaks',
  description:
    "The suffixes of leaked passwords' SHA-1 hashes that start with a 5-character prefix, for a screen to match a new password's own.",
  closedBecause: "Signing in is a person's",
});

/**
 * An app on a phone finishes signing in with Apple or Google: the provider's sign-in, in the
 * browser, came back to the app's own link with a one-time code, which this trades for the session
 * with the verifier the app started with (PKCE: its challenge was `base64url(sha256(verifier))`).
 * The code is spent on the first try, right or wrong.
 */
export const finishProviderSignIn = route({
  method: 'POST',
  path: '/v1/sign-in/finish',
  access: 'public',
  body: z.object({ code: z.string().min(16).max(128), verifier: z.string().max(128).optional() }),
  response: z.object({ token: z.string() }),
  noReplay: true,
  name: 'finish_provider_sign_in',
  description:
    "Trade the one-time code from a provider's sign-in, with the PKCE verifier the app started with, for the session's token, once.",
  closedBecause: "Signing in is a person's",
});
