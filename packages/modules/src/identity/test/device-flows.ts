import { createHash } from 'node:crypto';
import type { TestApp } from '@buffcore/server/testing';
import { expect, vi } from 'vitest';
import { type Jar, jar } from '../testing.ts';
import type { passkeyFlows } from './passkey-flows.ts';

/**
 * What the new-device tests do as a browser or a phone would: a password sign-in, the code from
 * its email, the confirmation step, and a look at what identity kept.
 */

type Flows = ReturnType<typeof passkeyFlows>;
type Person = Awaited<ReturnType<Flows['person']>>;

export function deviceFlows(t: () => TestApp, f: Flows) {
  /** The new-device emails each address was sent so far, as the tests asked for them. */
  const asked = new Map<string, number>();
  const mails = (to: string) =>
    t().app.outbox.filter((m) => m.to === to && m.template === 'emails.newDeviceCode');

  /** A password sign-in in this browser; the confirmation's token when one is asked for. */
  async function password(who: Person, cookies: Jar = jar(), extra: object = {}) {
    const res = await f.post(
      '/v1/auth/sign-in/email',
      { email: who.email, password: who.password, ...extra },
      cookies,
    );
    const body = res.json() as { code?: string; details?: { token?: string } };
    if (body.code === 'confirm_device') asked.set(who.email, (asked.get(who.email) ?? 0) + 1);
    return { res, cookies, token: body.details?.token ?? '' };
  }

  /** The code in the address's latest new-device email, once it has gone out. */
  async function code(email: string): Promise<string> {
    const n = asked.get(email) ?? 0;
    await vi.waitFor(() => expect(mails(email).length).toBeGreaterThanOrEqual(n), {
      timeout: 10_000,
    });
    return mails(email)[n - 1]?.subject.slice(0, 6) ?? '';
  }

  async function confirm(token: string, otp: string, cookies: Jar = jar()) {
    const res = await f.post('/v1/auth/sign-in/confirm-device', { token, code: otp }, cookies);
    return { res, cookies };
  }

  /** Sign in with an emailed code in a new browser. */
  async function codeSignIn(email: string, cookies: Jar = jar()) {
    const codes = () =>
      t().app.outbox.filter((m) => m.to === email && m.template === 'emails.signInCode');
    const before = codes().length;
    await f.post('/v1/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    await vi.waitFor(() => expect(codes().length).toBe(before + 1), { timeout: 10_000 });
    const otp = codes().at(-1)?.subject.slice(0, 6) ?? '';
    const res = await f.post('/v1/auth/sign-in/email-otp', { email, otp }, cookies);
    return { res, cookies };
  }

  /** A browser this person signed in on with a password and confirmed. */
  async function confirmed(who: Person): Promise<Jar> {
    const { token, cookies } = await password(who);
    const done = await confirm(token, await code(who.email), cookies);
    expect(done.res.statusCode).toBe(200);
    return cookies;
  }

  const cookieName = (cookies: Jar) =>
    cookies
      .header()
      .split('; ')
      .map((pair) => pair.split('=')[0] ?? '')
      .find((name) => name.endsWith('sign_in_device')) ?? '';

  /** The same browser signed out: its device cookie alone. */
  function deviceOnly(cookies: Jar): Jar {
    const name = cookieName(cookies);
    const pair = cookies
      .header()
      .split('; ')
      .find((p) => p.startsWith(`${name}=`));
    const only = jar();
    if (name && pair) only.take(`${pair}; Path=/`);
    return only;
  }

  /** The device ID this browser holds. */
  const deviceIdOf = (cookies: Jar) =>
    cookies
      .header()
      .split('; ')
      .find((p) => p.startsWith(`${cookieName(cookies)}=`))
      ?.split('=')[1] ?? '';

  /** The same browser without its session (its two-step trust stays). */
  function signedOut(cookies: Jar): Jar {
    const rest = jar();
    for (const pair of cookies.header().split('; ')) {
      if (pair && !/session_(token|data)=/.test(pair)) rest.take(`${pair}; Path=/`);
    }
    return rest;
  }

  /** Let a confirmation's code run out of time. */
  async function expire(token: string) {
    const key = `${t().app.keyPrefix}new-device:${createHash('sha256').update(token).digest('hex')}`;
    await t().app.redis.hset(key, 'until', '0');
  }

  /** The devices this person's sessions are bound to; only this browser's when given. */
  async function sessionDevices(userId: string, cookies?: Jar): Promise<(string | null)[]> {
    const rows = await t()
      .app.orm.em.fork()
      .execute<{ device_id: string | null }[]>(
        `select device_id from auth_sessions where user_id = ? ${cookies ? 'and token = ?' : ''}`,
        cookies ? [userId, cookies.sessionToken()] : [userId],
      );
    return rows.map((r) => r.device_id);
  }

  const listed = async (cookies: Jar) =>
    ((await f.get('/v1/me/sign-in', cookies)).json().devices.list as unknown[]).length;

  /** A phone's call: its device in the header, never a cookie. */
  let client = 0;
  async function phone(url: string, payload: Record<string, string>, device: string) {
    const res = await t().server.inject({
      method: 'POST',
      url,
      payload,
      headers: { 'x-ape-sign-in-device': device, 'x-forwarded-for': `198.19.0.${++client}` },
    });
    const email = payload.email;
    if (email && res.json().code === 'confirm_device') {
      asked.set(email, (asked.get(email) ?? 0) + 1);
    }
    return res;
  }

  return {
    password,
    code,
    confirm,
    confirmed,
    codeSignIn,
    cookieName,
    deviceOnly,
    deviceIdOf,
    signedOut,
    expire,
    sessionDevices,
    listed,
    phone,
    mails,
  };
}
