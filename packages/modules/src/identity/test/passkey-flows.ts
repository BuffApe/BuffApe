import { uuidv7 } from '@buffcore/db';
import type { TestApp } from '@buffcore/server/testing';
import { hashPassword } from 'better-auth/crypto';
import { AuthAccount, Operator, User } from '../entities.ts';
import { type Jar, jar, totp } from '../testing.ts';
import { type Authenticator, softAuthenticator } from './authenticator.ts';

/**
 * What the passkey tests do as a browser would: sign in with a password and two-step sign-in, add
 * a passkey and sign in with one, against the test app's sign-in library.
 */

/** The console's address: the relying party and the origin every call comes from. */
export const ADMIN = 'http://localhost:4301';

/** The app's address: where members sign in, and use their passkeys while offered. */
export const APP = 'http://localhost:4302';

export function passkeyFlows(t: () => TestApp, origin = ADMIN) {
  // Each call from its own client address: these flows make more sign-in tries than one client
  // may in ten minutes (`limits.ts`, tested there).
  let client = 0;
  const headers = (cookies: Jar) => ({
    origin,
    cookie: cookies.header(),
    'x-forwarded-for': `198.18.${Math.floor(++client / 250)}.${client % 250}`,
  });
  const post = async (url: string, payload: unknown, cookies = jar()) => {
    const res = await t().server.inject({
      method: 'POST',
      url,
      payload: payload as object,
      headers: headers(cookies),
    });
    cookies.take(res.headers['set-cookie']);
    return res;
  };
  const get = async (url: string, cookies = jar()) => {
    const res = await t().server.inject({ url, headers: headers(cookies) });
    cookies.take(res.headers['set-cookie']);
    return res;
  };
  const del = (url: string, cookies: Jar) =>
    t().server.inject({ method: 'DELETE', url, headers: headers(cookies) });

  /** A person who signs in with a password; an operator with these roles when given. */
  async function person(name: string, roles?: string[]) {
    const id = uuidv7();
    const email = `${name.toLowerCase()}@example.test`;
    const password = `${name.toLowerCase()}-dev-password`;
    const em = t().app.orm.em.fork();
    const now = new Date();
    em.create(User, {
      id,
      name,
      email,
      emailVerified: true,
      locale: 'en',
      createdAt: now,
      updatedAt: now,
    });
    em.create(AuthAccount, {
      id: uuidv7(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    });
    if (roles) em.create(Operator, { userId: id, roles, status: 'active' });
    await em.flush();
    return { id, email, password, totpURI: '', backupCodes: [] as string[] };
  }

  type Person = Awaited<ReturnType<typeof person>>;

  /** Sign in with the password; with two-step sign-in on, its code next (a backup code if asked). */
  async function signIn(who: Person, opts: { backup?: boolean } = {}) {
    const cookies = jar();
    const first = await post(
      '/v1/auth/sign-in/email',
      { email: who.email, password: who.password },
      cookies,
    );
    if (!first.json().twoFactorRedirect) return { cookies, res: first };
    const res = opts.backup
      ? await post(
          '/v1/auth/two-factor/verify-backup-code',
          { code: who.backupCodes.pop() },
          cookies,
        )
      : await post('/v1/auth/two-factor/verify-totp', { code: totp(who.totpURI) }, cookies);
    return { cookies, res };
  }

  /** Turn on two-step sign-in in this sign-in, keeping its secret and backup codes. */
  async function turnOnTwoStep(who: Person, cookies: Jar) {
    const enable = await post('/v1/auth/two-factor/enable', { password: who.password }, cookies);
    who.totpURI = enable.json().totpURI;
    who.backupCodes = enable.json().backupCodes;
    return post('/v1/auth/two-factor/verify-totp', { code: totp(who.totpURI) }, cookies);
  }

  /** Add a passkey under this name in this sign-in, as the console does. */
  async function addPasskey(cookies: Jar, name: string, key: Authenticator = newKey()) {
    const options = await get('/v1/auth/passkey/generate-register-options', cookies);
    if (options.statusCode !== 200) return { res: options, key };
    const res = await post(
      '/v1/auth/passkey/verify-registration',
      { response: key.create(options.json()), name },
      cookies,
    );
    return { res, key };
  }

  /** Sign in with this passkey in a new browser. */
  async function passkeySignIn(key: Authenticator) {
    const cookies = jar();
    const options = await get('/v1/auth/passkey/generate-authenticate-options', cookies);
    const res = await post(
      '/v1/auth/passkey/verify-authentication',
      { response: key.get(options.json()) },
      cookies,
    );
    return { cookies, res };
  }

  const newKey = (opts: Parameters<typeof softAuthenticator>[2] = {}) =>
    softAuthenticator('localhost', origin, opts);

  return { get, post, del, person, signIn, turnOnTwoStep, addPasskey, passkeySignIn, newKey };
}
