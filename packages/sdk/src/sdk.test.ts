import { createServer, type RequestListener } from 'node:http';
import { ok, route, zId } from '@buffcore/contracts';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiCallError, createClient, uuidv7 } from './client.ts';
import { createTracker } from './tracker.ts';

const getThing = route({
  method: 'GET',
  path: '/v1/things/:thingId',
  params: z.object({ thingId: zId }),
  query: z.object({ full: z.boolean().optional() }),
  response: z.object({ id: zId }),
  name: 'get_thing',
});
const archive = route({
  method: 'POST',
  path: '/v1/things',
  body: z.object({ name: z.string() }),
  response: ok,
  name: 'archive_thing',
});

function fakeFetch(reply: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body } = reply(url, init);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('createClient', () => {
  it('sets one acting account for API calls and leaves sign-in and device requests unscoped', async () => {
    const f = fakeFetch(() => ({ body: { ok: true } }));
    const accountId = uuidv7();
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn, accountId });
    await api.call(archive, { body: { name: 'archive' } });
    await api.download('/file');
    await api.fetch('http://api/file');
    await api.auth.signOut();
    await createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      accountId,
      getDevice: () => ({ secret: 'grant' }),
    }).call(archive, { body: { name: 'device' } });
    expect(f.calls.map(({ init }) => new Headers(init.headers).get('x-account-id'))).toEqual([
      accountId,
      accountId,
      accountId,
      null,
      null,
    ]);
  });

  it('sends the account only to the parsed API origin', async () => {
    const f = fakeFetch(() => ({ body: {} }));
    const accountId = uuidv7();
    const api = createClient({
      baseUrl: 'https://api.test',
      services: ['https://speech.test/v1'],
      fetch: f.fn,
      accountId,
    });
    await api.request('GET', '/v1/notes');
    await api.request('GET', 'https://api.test:443/v1/notes');
    await api.request('GET', 'https://speech.test/v1/voices');
    await api.fetch('https://speech.test/v1/voices', { headers: { 'X-Account-Id': accountId } });
    await expect(api.fetch('https://speech.test/v1/../private')).rejects.toThrow('Not the API');
    expect(
      f.calls.map(({ url, init }) => [
        new URL(url).origin,
        new Headers(init.headers).get('x-account-id'),
      ]),
    ).toEqual([
      ['https://api.test', accountId],
      ['https://api.test', accountId],
      ['https://speech.test', null],
      ['https://speech.test', null],
    ]);
  });

  it('rejects a redirect before following it with the account header', async ({
    onTestFinished,
  }) => {
    async function listen(handler: RequestListener) {
      const server = createServer(handler);
      await new Promise<void>((ready, fail) =>
        server.once('error', fail).listen(0, '127.0.0.1', ready),
      );
      onTestFinished(
        () =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      );
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
      return `http://127.0.0.1:${address.port}`;
    }
    const received: (string | null)[] = [];
    const target = await listen((request, reply) => {
      received.push(request.headers['x-account-id']?.toString() ?? null);
      reply.end('{}');
    });
    const baseUrl = await listen((_request, reply) =>
      reply.writeHead(302, { location: target }).end(),
    );
    const api = createClient({ baseUrl, accountId: uuidv7() });
    await expect(api.fetch(`${baseUrl}/redirect`, { redirect: 'follow' })).rejects.toThrow();
    expect(received).toEqual([]);
    await createClient({ baseUrl }).fetch(`${baseUrl}/redirect`);
    expect(received).toEqual([null]);
  });

  it('omits the account on typed public, raw public and device routes', async () => {
    const f = fakeFetch(() => ({ body: {} }));
    const api = createClient({ baseUrl: 'https://api.test', accountId: uuidv7(), fetch: f.fn });
    await api.call(route({ ...archive, path: '/v1/public-custom', access: 'public' }), {
      body: { name: 'public' },
    });
    await api.request('POST', '/v1/sign-up', {});
    await api.request('GET', '/v1/sign-in/options');
    await api.fetch('https://api.test/v1/auth/session');
    await api.request('GET', '/v1/device');
    await api.fetch('https://api.test/v1/devices/pair');
    await api.request('GET', '/v1/legal/privacy');
    expect(f.calls.map(({ init }) => new Headers(init.headers).get('x-account-id'))).toEqual(
      Array(7).fill(null),
    );
  });

  it('fills paths and queries, sends the language and an idempotency key on writes', async () => {
    const f = fakeFetch(() => ({ body: { id: 'x', ok: true } }));
    const api = createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      getLocale: () => 'es-US',
      getToken: () => 'tok',
    });
    const id = uuidv7();
    await api.call(getThing, { params: { thingId: id }, query: { full: true } });
    await api.call(archive, { body: { name: 'n' } });
    expect(f.calls[0]?.url).toBe(`http://api/v1/things/${id}?full=true`);
    const h0 = f.calls[0]?.init.headers as Record<string, string>;
    expect(h0['accept-language']).toBe('es-US');
    expect(h0.authorization).toBe('Bearer tok');
    expect(h0['idempotency-key']).toBeUndefined();
    const h1 = (f.calls[1]?.init.headers ?? {}) as Record<string, string>;
    expect(h1['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('omits the body and JSON content type when an optional body is absent', async () => {
    const optionalBody = route({
      method: 'POST',
      path: '/v1/things/:thingId/reject',
      params: getThing.params,
      body: z.object({ note: z.string().optional() }).optional(),
      response: ok,
      name: 'reject_thing',
    });
    const f = fakeFetch(() => ({ body: { ok: true } }));
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    const params = { thingId: uuidv7() };
    await api.call(optionalBody, { params });
    await api.call(optionalBody, { params, body: undefined });
    await api.call(optionalBody, { params, body: { note: 'x' } });
    for (const call of f.calls.slice(0, 2)) {
      expect(call.url).toBe(`http://api/v1/things/${params.thingId}/reject`);
      expect(call.init).not.toHaveProperty('body');
      expect(new Headers(call.init.headers).has('content-type')).toBe(false);
    }
    expect(f.calls[2]?.init.body).toBe(JSON.stringify({ note: 'x' }));
    expect(new Headers(f.calls[2]?.init.headers).get('content-type')).toBe('application/json');
  });

  it('throws the one error shape', async () => {
    const f = fakeFetch(() => ({
      status: 403,
      body: { code: 'forbidden', messageKey: 'core.errors.forbidden', requestId: 'r1' },
    }));
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    const error = await api.call(archive, { body: { name: 'n' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiCallError);
    expect(error).toMatchObject({
      status: 403,
      code: 'forbidden',
      messageKey: 'core.errors.forbidden',
      requestId: 'r1',
    });
  });

  it('downloads a file signed in, and a refusal throws the one error shape', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (status === 200) return new Response(new Uint8Array([80, 75, 3, 4]), { status });
      if (status === 502) return new Response('<html>bad gateway</html>', { status });
      return new Response(JSON.stringify({ code: 'export_expired' }), { status });
    }) as unknown as typeof fetch;
    const api = createClient({ baseUrl: 'http://api', fetch: fn, getToken: () => 'tok' });
    const blob = await api.download('/v1/privacy/requests/r1/download');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4]));
    expect(calls[0]?.url).toBe('http://api/v1/privacy/requests/r1/download');
    expect(calls[0]?.init.credentials).toBe('include');
    expect((calls[0]?.init.headers as Record<string, string> | undefined)?.authorization).toBe(
      'Bearer tok',
    );
    status = 410;
    await expect(api.download('/x')).rejects.toMatchObject({
      status: 410,
      code: 'export_expired',
    });
    status = 502;
    await expect(api.download('/x')).rejects.toMatchObject({ status: 502, code: 'internal' });
  });

  it('downloads in profile mode with the grant, never the member’s token or cookie', async () => {
    const calls: RequestInit[] = [];
    const fn = (async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response(new Uint8Array([1]), { status: 200 });
    }) as unknown as typeof fetch;
    const getToken = vi.fn(() => 'member-token');
    const api = createClient({
      baseUrl: 'http://api',
      fetch: fn,
      getToken,
      getDevice: () => ({ secret: 'grant-secret', profileId: 'p1' }),
    });
    await api.download('/x');
    expect(calls[0]?.credentials).toBe('omit');
    expect(calls[0]?.headers).toMatchObject({
      'x-ape-device': 'grant-secret',
      'x-ape-profile': 'p1',
    });
    expect(Object.keys(calls[0]?.headers ?? {})).not.toContain('authorization');
    expect(getToken).not.toHaveBeenCalled();
  });

  it('fetch sends a device’s credentials to a service the product named, and nowhere else', async () => {
    const f = fakeFetch(() => ({ body: {} }));
    const api = createClient({
      baseUrl: 'http://api.test',
      services: ['https://speech.test/'],
      fetch: f.fn,
      getToken: () => 'member-token',
      getDevice: () => ({ secret: 'grant-secret', profileId: 'p1' }),
    });
    await api.fetch('https://speech.test/v1/speech/tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ape-device': 'forged' },
      body: '{}',
    });
    await api.fetch('http://api.test/v1/x');
    expect(f.calls.map((c) => c.url)).toEqual([
      'https://speech.test/v1/speech/tts',
      'http://api.test/v1/x',
    ]);
    for (const { init } of f.calls) {
      expect(init.credentials).toBe('omit');
      expect(init.headers).toMatchObject({ 'x-ape-device': 'grant-secret', 'x-ape-profile': 'p1' });
      expect(Object.keys(init.headers ?? {})).not.toContain('authorization');
    }
    expect(f.calls[0]?.init.headers).toMatchObject({ 'content-type': 'application/json' });
    for (const stranger of [
      'https://speech.test.evil.example/v1/speech/tts',
      'https://evil.example/?u=https://speech.test/',
      'http://speech.test/v1/speech/tts',
    ])
      await expect(api.fetch(stranger)).rejects.toThrow('Not the API');
    expect(f.calls).toHaveLength(2);
  });

  it('fetch sends the member’s session to a named service when no device acts', async () => {
    const f = fakeFetch(() => ({ body: {} }));
    const api = createClient({
      baseUrl: 'http://api.test',
      services: ['https://speech.test'],
      fetch: f.fn,
      getToken: () => 'member-token',
    });
    await api.fetch('https://speech.test/v1/speech/tts');
    expect(f.calls[0]?.init.credentials).toBe('include');
    expect(f.calls[0]?.init.headers).toMatchObject({ authorization: 'Bearer member-token' });
  });

  it('shows the message key through t(), else the server’s sentence', async () => {
    const f = fakeFetch(() => ({
      status: 409,
      body: {
        code: 'set_state',
        messageKey: 'content.errors.setState.rolled_back',
        message: 'Este conjunto se revirtió.',
        details: { title: 'Tips' },
      },
    }));
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    const error = (await api
      .call(archive, { body: { name: 'n' } })
      .catch((e: unknown) => e)) as ApiCallError;
    expect(error.message).toBe('Este conjunto se revirtió.');
    // A catalog without the key gives the key back: the server's sentence shows.
    expect(error.text((key) => key)).toBe('Este conjunto se revirtió.');
    // A catalog with the key wins, and gets the details to fill in.
    const asked: unknown[] = [];
    expect(
      error.text((key, values) => {
        asked.push(values);
        return `own: ${key}`;
      }),
    ).toBe('own: content.errors.setState.rolled_back');
    expect(asked).toEqual([{ title: 'Tips' }]);
  });

  it('shows the key when an older server sent no sentence', async () => {
    const f = fakeFetch(() => ({ status: 409, body: { code: 'x', messageKey: 'mod.errors.x' } }));
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    const error = (await api
      .call(archive, { body: { name: 'n' } })
      .catch((e: unknown) => e)) as ApiCallError;
    expect(error.message).toBe('x');
    expect(error.text((key) => key)).toBe('mod.errors.x');
  });

  it('sends extra headers on every call: reads, writes and sign-in', async () => {
    const f = fakeFetch(() => ({ body: { id: 'x', ok: true } }));
    const api = createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      headers: { 'x-ape-preview': 'preview-token' },
    });
    await api.call(getThing, { params: { thingId: uuidv7() } });
    await api.call(archive, { body: { name: 'n' } });
    await api.auth.signOut();
    const sent = f.calls.map((c) => (c.init.headers as Record<string, string>)['x-ape-preview']);
    expect(sent).toEqual(['preview-token', 'preview-token', 'preview-token']);
    // The URL never carries it.
    expect(f.calls.some((c) => c.url.includes('preview-token'))).toBe(false);
  });

  it('in profile mode sends the grant and the profile, never the member’s token or cookie', async () => {
    const f = fakeFetch(() => ({ body: { id: 'x', ok: true } }));
    let device: { secret: string; profileId?: string } | null = { secret: 'grant-secret' };
    const getToken = vi.fn(() => 'member-token');
    const api = createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      getToken,
      getDevice: () => device,
    });
    await api.call(getThing, { params: { thingId: uuidv7() } });
    device = { secret: 'grant-secret', profileId: 'p1' };
    await api.call(archive, { body: { name: 'n' } });
    await api.auth.signOut();
    for (const { init } of f.calls) {
      const h = init.headers as Record<string, string>;
      expect(h['x-ape-device']).toBe('grant-secret');
      expect(h.authorization).toBeUndefined();
      expect(init.credentials).toBe('omit');
    }
    expect(getToken).not.toHaveBeenCalled();
    const sent = f.calls.map((c) => (c.init.headers as Record<string, string>)['x-ape-profile']);
    expect(sent).toEqual([undefined, 'p1', 'p1']);
    // Member mode again: the session as before, and no device headers.
    device = null;
    await api.call(getThing, { params: { thingId: uuidv7() } });
    const last = f.calls.at(-1)?.init;
    expect(last?.credentials).toBe('include');
    expect(last?.headers).toMatchObject({ authorization: 'Bearer member-token' });
    expect(Object.keys(last?.headers ?? {})).not.toContain('x-ape-device');
  });

  it('waits for the grant to load before any call goes out', async () => {
    const f = fakeFetch(() => ({ body: { id: 'x' } }));
    let loaded: (value: { secret: string }) => void = () => undefined;
    const grant = new Promise<{ secret: string }>((resolve) => {
      loaded = resolve;
    });
    const api = createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      getToken: () => 'member-token',
      getDevice: () => grant,
    });
    const call = api.call(getThing, { params: { thingId: uuidv7() } });
    await Promise.resolve();
    expect(f.calls).toHaveLength(0);
    loaded({ secret: 'grant-secret' });
    await call;
    expect(f.calls[0]?.init.headers).not.toHaveProperty('authorization');
  });

  it('tells the shell when a call made with a grant is refused for the device’s sake', async () => {
    const answers: Record<string, { status: number; body: unknown }> = {
      '/v1/things/a': { status: 401, body: { code: 'device_unknown' } },
      '/v1/things/b': { status: 403, body: { code: 'profile_not_on_device' } },
      '/v1/things/c': { status: 403, body: { code: 'consent_required' } },
      '/v1/things/d': { status: 403, body: { code: 'forbidden' } },
      '/v1/things/e': { status: 403, body: { code: 'profile_paused' } },
    };
    const f = fakeFetch((url) => answers[new URL(url).pathname] ?? { body: {} });
    const refused = vi.fn();
    const sent = { secret: 'grant-secret', profileId: 'p1' };
    let device: typeof sent | null = sent;
    const api = createClient({
      baseUrl: 'http://api',
      fetch: f.fn,
      getDevice: () => device,
      onDeviceRefused: refused,
    });
    const get = (path: string) => api.request('GET', path).catch((e: unknown) => e);
    for (const id of ['a', 'b', 'c', 'd', 'e'])
      expect(await get(`/v1/things/${id}`)).toBeInstanceOf(ApiCallError);
    expect(refused.mock.calls).toEqual([
      ['device_unknown', sent],
      ['profile_not_on_device', sent],
      ['consent_required', sent],
      ['profile_paused', sent],
    ]);
    // A member's call refused the same way is not the device's business.
    device = null;
    await get('/v1/things/a');
    expect(refused).toHaveBeenCalledTimes(4);
  });

  it('asks for a password reset code and resets with it, refusals in the one error shape', async () => {
    const f = fakeFetch((url) =>
      url.endsWith('/reset-password')
        ? { status: 400, body: { code: 'INVALID_OTP', message: 'Invalid OTP' } }
        : { body: { success: true } },
    );
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    expect(await api.auth.requestPasswordReset('member@example.test')).toEqual({ success: true });
    const error = await api.auth
      .resetPassword('member@example.test', '123456', 'a-new-long-password')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 400, code: 'INVALID_OTP' });
    expect(f.calls.map((c) => [c.url, c.init.method, JSON.parse(String(c.init.body))])).toEqual([
      [
        'http://api/v1/auth/email-otp/request-password-reset',
        'POST',
        { email: 'member@example.test' },
      ],
      [
        'http://api/v1/auth/email-otp/reset-password',
        'POST',
        { email: 'member@example.test', otp: '123456', password: 'a-new-long-password' },
      ],
    ]);
  });

  it('reads an MCP client’s name and answers the consent page with its signed request', async () => {
    const f = fakeFetch((url) =>
      url.includes('/public-client')
        ? { body: { client_id: 'c-1', client_name: 'Claude' } }
        : { body: { url: 'http://localhost:33418/callback?code=x' } },
    );
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    expect(await api.auth.oauthClient('c 1')).toEqual({ client_id: 'c-1', client_name: 'Claude' });
    expect(await api.auth.oauthConsent(false, 'client_id=c-1&sig=s')).toEqual({
      url: 'http://localhost:33418/callback?code=x',
    });
    expect(f.calls.map((c) => [c.url, c.init.method])).toEqual([
      ['http://api/v1/auth/oauth2/public-client?client_id=c+1', 'GET'],
      ['http://api/v1/auth/oauth2/consent', 'POST'],
    ]);
    expect(JSON.parse(String(f.calls[1]?.init.body))).toEqual({
      accept: false,
      oauth_query: 'client_id=c-1&sig=s',
    });
  });
});

describe('createTracker', () => {
  it('batches events and keeps them when sending fails', async () => {
    let fail = true;
    const f = fakeFetch(() =>
      fail ? { status: 500, body: {} } : { body: { accepted: 2, rejected: 0 } },
    );
    const api = createClient({ baseUrl: 'http://api', fetch: f.fn });
    const tracker = createTracker({
      client: api,
      app: { surface: 'web', version: '1', platform: 'web' },
      getLocale: () => 'en',
      flushMs: 60_000,
    });
    tracker.track('app_opened');
    tracker.track('note_created', { titled: true });
    await tracker.flush();
    fail = false;
    await tracker.flush();
    const sent = JSON.parse(String(f.calls[1]?.init.body));
    expect(sent.events.map((e: { name: string }) => e.name)).toEqual([
      'app_opened',
      'note_created',
    ]);
    expect(sent.events[0].app).toEqual({
      surface: 'web',
      version: '1',
      platform: 'web',
      locale: 'en',
    });
  });

  it('makes time-ordered UUIDv7s', () => {
    expect(uuidv7(1000) < uuidv7(2000)).toBe(true);
    expect(uuidv7()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
