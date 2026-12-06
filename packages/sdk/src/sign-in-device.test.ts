import { ok, route } from '@buffcore/contracts';
import { describe, expect, it } from 'vitest';
import { ApiCallError, createClient } from './client.ts';
import { confirmDeviceOf } from './client-auth.ts';

/** A member's new device (`signIn.newDevice: 'confirm'`), as the SDK sees it. */

const anyRoute = route({ method: 'GET', path: '/v1/me', response: ok, name: 'get_any' });

function fakeFetch(reply: (url: string) => { status?: number; body: unknown; device?: string }) {
  const sent: { url: string; device: string | null }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    sent.push({ url, device: new Headers(init.headers).get('x-ape-sign-in-device') });
    const { status = 200, body, device } = reply(url);
    const headers = device ? { 'x-ape-sign-in-device': device } : undefined;
    return new Response(JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { fn, sent };
}

describe('the sign-in device', () => {
  it("a phone sends its device on sign-in calls only, and keeps the one it's given", async () => {
    let stored: string | null = null;
    const store = {
      get: () => stored,
      set: (id: string) => {
        stored = id;
      },
    };
    const given = 'D'.repeat(43);
    const f = fakeFetch((url) =>
      url.endsWith('/confirm-device')
        ? { body: { token: 's' }, device: given }
        : { body: { ok: true } },
    );
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn, signInDevice: store });
    await api.auth.confirmDevice('t', '123456');
    await api.auth.signIn('a@example.test', 'pw');
    await api.call(anyRoute, {});
    expect(f.sent).toEqual([
      { url: 'http://api/v1/auth/sign-in/confirm-device', device: 'new' },
      { url: 'http://api/v1/auth/sign-in/email', device: given },
      { url: 'http://api/v1/me', device: null },
    ]);
    expect(stored).toBe(given);
  });

  it('refuses a device store in a browser', () => {
    const store = { get: () => null, set: () => undefined };
    Object.assign(globalThis, { document: {} });
    try {
      expect(() =>
        createClient({
          baseUrl: 'http://api',
          fetch: fakeFetch(() => ({ body: {} })).fn,
          signInDevice: store,
        }),
      ).toThrow(/native apps/);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('the web sends none: its cookie carries the device', async () => {
    const f = fakeFetch(() => ({ body: {}, device: 'ignored' }));
    await createClient({ baseUrl: 'http://api', fetch: f.fn }).auth.signIn('a@example.test', 'p');
    expect(f.sent[0]?.device).toBeNull();
  });

  it('reads the confirm_device answer, and nothing else', async () => {
    const details = { token: 'tok', ways: ['email-code', 'passkey'], minutes: 10 };
    const f = fakeFetch(() => ({
      status: 403,
      body: { code: 'confirm_device', message: 'Confirm', details },
    }));
    const error = await createClient({ baseUrl: 'http://api', fetch: f.fn })
      .auth.signIn('a@example.test', 'p')
      .catch((e: unknown) => e);
    expect(confirmDeviceOf(error)).toEqual(details);
    expect(
      confirmDeviceOf(new ApiCallError(401, { code: 'INVALID_EMAIL_OR_PASSWORD' })),
    ).toBeNull();
    expect(confirmDeviceOf(new Error('confirm_device'))).toBeNull();
  });
});
