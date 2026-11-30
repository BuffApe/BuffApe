import { defineProduct } from '@buffcore/config';
import { ok, route, zId } from '@buffcore/contracts';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ACTOR_KINDS_REGISTRY } from './actor-kinds.ts';
import { BUFFCORE_VERSION, createApp, LOG_REDACT, logRedact } from './app.ts';
import { AppError } from './errors.ts';
import { fakeHttp } from './http.ts';
import { type Actor, type AuditEntry, defineModule, type ErrorReport, handle } from './module.ts';
import { redact } from './redact.ts';
import { createServer } from './server.ts';
import { actAs, createTestApp, type TestApp, testEnv } from './testing.ts';

const ping = route({
  name: 'get_ping',
  method: 'GET',
  path: '/v1/ping',
  access: 'public',
  response: z.object({ pong: z.literal(true) }),
});
const getThing = route({
  name: 'get_things',
  method: 'GET',
  path: '/v1/things/:thingId',
  params: z.object({ thingId: zId }),
  response: z.object({ id: zId, viewer: z.string() }),
});
const archiveThing = route({
  method: 'POST',
  path: '/v1/admin/things/:thingId/archive',
  params: z.object({ thingId: zId }),
  body: z.object({ reason: z.string().min(3), email: z.email().optional() }),
  response: ok,
  roles: ['support'],
  name: 'archive_thing',
  action: { risk: 'low' },
});
const count = route({
  name: 'post_count',
  method: 'POST',
  path: '/v1/count',
  access: 'public',
  response: z.object({ n: z.number() }),
});
const optionalBody = route({
  name: 'post_optional',
  method: 'POST',
  path: '/v1/optional',
  access: 'public',
  body: z.object({ note: z.string().optional() }).optional(),
  response: z.object({ missing: z.boolean() }),
});
const defaultBody = route({
  ...optionalBody,
  name: 'post_default',
  path: '/v1/default',
  body: z.object({ note: z.string().trim() }).default({ note: 'default' }),
  response: z.object({ note: z.string() }),
});
/** A write the embedded preview may call; and an admin write that says so, which still refuses it. */
const tryThing = route({
  name: 'post_try',
  method: 'POST',
  path: '/v1/try',
  response: ok,
  preview: true,
});
const adminTry = route({
  name: 'post_admin_try',
  method: 'POST',
  path: '/v1/admin/try',
  response: ok,
  roles: ['owner'],
  preview: true,
});
const boom = route({
  name: 'get_boom',
  method: 'GET',
  path: '/v1/boom',
  access: 'public',
  response: ok,
});
const gone = route({
  name: 'get_gone',
  method: 'GET',
  path: '/v1/gone',
  access: 'public',
  response: ok,
});
const lost = route({
  name: 'get_lost',
  method: 'GET',
  path: '/v1/lost',
  access: 'public',
  response: ok,
});

const audits: AuditEntry[] = [];
const errors: { error: unknown; report: ErrorReport }[] = [];
let counter = 0;

const testModule = defineModule({
  key: 'things',
  description: 'A module for testing the server.',
  // Made for an earlier release: every version check is a minimum, so it runs on this one.
  requires: { buffcore: '0.2.0' },
  switches: { lamp: { description: 'The lamp' } },
  routes: [
    handle(ping, async () => ({ pong: true })),
    handle(getThing, async ({ params }, ctx) => ({
      id: params.thingId,
      viewer: ctx.actor?.kind ?? 'none',
    })),
    handle(archiveThing, async () => ({ ok: true })),
    handle(count, async () => ({ n: ++counter })),
    handle(optionalBody, async ({ body }) => ({ missing: body === undefined })),
    handle(defaultBody, async ({ body }) => body),
    handle(tryThing, async () => ({ ok: true })),
    handle(adminTry, async () => ({ ok: true })),
    handle(boom, async () => {
      throw new Error('kaboom with jane@example.com');
    }),
    handle(gone, async () => {
      throw new AppError(
        { code: 'gone', status: 410, messageKey: 'things.errors.gone' },
        { name: 'lamp' },
      );
    }),
    // A key no catalog has.
    handle(lost, async () => {
      throw new AppError({ code: 'lost', status: 409, messageKey: 'things.errors.lost' });
    }),
  ],
  catalog: {
    en: { 'things.errors.gone': 'The thing “{name}” is gone.' },
    es: { 'things.errors.gone': 'La cosa «{name}» ya no está.' },
  },
  hooks: {
    'server.audit': async (_ctx, entry) => void audits.push(entry),
    'server.onError': async (error, report) => void errors.push({ error, report }),
  },
});

const ID = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
const as = actAs;
const member: Actor = { kind: 'member', id: 'm1' };
const support: Actor = { kind: 'operator', id: 'o1', roles: ['support'] };

describe('createServer', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [testModule] });
  });
  afterAll(async () => t?.close());

  it('answers public routes with a request ID', async () => {
    const res = await t.server.inject({
      url: '/v1/ping',
      headers: { 'x-request-id': 'req-12345678' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pong: true });
    expect(res.headers['x-request-id']).toBe('req-12345678');
  });

  it('needs sign-in by default, with the one error shape', async () => {
    const res = await t.server.inject({ url: `/v1/things/${ID}` });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({
      code: 'unauthenticated',
      messageKey: 'core.errors.unauthenticated',
    });
    expect(res.json().requestId).toBeTruthy();
    const signedIn = await t.server.inject({ url: `/v1/things/${ID}`, headers: as(member) });
    expect(signedIn.json()).toEqual({ id: ID, viewer: 'member' });
  });

  it('checks roles, refuses operators without two-step sign-in, and audits writes and denials', async () => {
    audits.length = 0;
    const url = `/v1/admin/things/${ID}/archive`;
    const payload = { reason: 'duplicate' };
    expect(
      (await t.server.inject({ method: 'POST', url, payload, headers: as(member) })).statusCode,
    ).toBe(403);
    const noTwoFactor = await t.server.inject({
      method: 'POST',
      url,
      payload,
      headers: as({ ...support, needsTwoFactor: true }),
    });
    expect(noTwoFactor.json().code).toBe('two_factor_required');
    expect(
      (await t.server.inject({ method: 'POST', url, payload, headers: as(support) })).json(),
    ).toEqual({ ok: true });
    const owner = as({ kind: 'operator', id: 'o2', roles: ['owner'] });
    expect(
      (await t.server.inject({ method: 'POST', url, payload, headers: owner })).statusCode,
    ).toBe(200);
    expect(audits.map((a) => a.result)).toEqual(['denied', 'denied', 'ok', 'ok']);
    expect(audits[2]).toMatchObject({
      action: 'things.archive_thing',
      objectType: 'thing',
      objectId: ID,
    });
  });

  it("keeps a kind a package adds closed, and refuses one carrying a member's fields", async () => {
    const status = async (url: string, actor: Actor) =>
      (await t.server.inject({ url, headers: as(actor) })).statusCode;
    const kiosk: Actor = { kind: 'kiosk', id: 'k1', accountId: 'a1' };
    expect(await status(`/v1/things/${ID}`, kiosk)).toBe(403);
    expect(await status('/v1/ping', kiosk)).toBe(200);
    // An authenticator's mistake fails the request; it never passes a member's check.
    const posing: Actor = { ...kiosk, accountIds: ['a1'] };
    expect(await status(`/v1/things/${ID}`, posing)).toBe(500);
    expect(await status('/v1/ping', { ...kiosk, roles: ['owner'] })).toBe(500);
  });

  it('lets a preview read, and write only where a route opts in; never an admin route', async () => {
    const subject = { type: 'pupil', id: ID };
    const preview = as({ kind: 'member', id: 'p1', accountIds: [], preview: { subject } });
    const status = async (method: 'GET' | 'POST', url: string, headers = preview) =>
      (await t.server.inject({ method, url, headers })).statusCode;
    expect(await status('GET', `/v1/things/${ID}`)).toBe(200);
    expect(await status('POST', '/v1/try')).toBe(200);
    expect(await status('POST', '/v1/count')).toBe(403);
    expect(await status('POST', '/v1/admin/try')).toBe(403);
    // Even a preview acting for an Owner; the Owner without it may.
    const owner: Actor = { kind: 'operator', id: 'o3', roles: ['owner'] };
    expect(await status('POST', '/v1/admin/try', as({ ...owner, preview: {} }))).toBe(403);
    expect(await status('POST', '/v1/admin/try', as(owner))).toBe(200);
    expect(await status('POST', '/v1/try', as(member))).toBe(200);
  });

  it('returns validation problems in the reader language', async () => {
    const url = `/v1/admin/things/${ID}/archive`;
    const send = (lang: string) =>
      t.server.inject({
        method: 'POST',
        url,
        payload: { reason: 'x' },
        headers: { ...as(support), 'accept-language': lang },
      });
    const en = (await send('en-US')).json();
    const es = (await send('es-MX,es;q=0.9')).json();
    expect(en.code).toBe('validation_failed');
    expect(en.details.issues[0].path).toContain('reason');
    expect(es.details.issues[0].message).not.toBe(en.details.issues[0].message);
  });

  it('passes a missing optional body to the handler as undefined', async () => {
    expect(optionalBody.body.safeParse(undefined).success).toBe(true);
    const res = await t.server.inject({ method: 'POST', url: '/v1/optional' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ missing: true });
  });

  it('refuses a missing required body with the existing validation error', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/things/${ID}/archive`,
      headers: as(support),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'validation_failed',
      messageKey: 'core.errors.validationFailed',
      details: { issues: [{ path: 'body/', message: expect.any(String) }] },
    });
  });

  it('still validates supplied optional bodies, including explicit JSON null', async () => {
    for (const payload of [{}, { note: 'x' }]) {
      const res = await t.server.inject({ method: 'POST', url: '/v1/optional', payload });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ missing: false });
    }
    for (const payload of ['null', '{"note":1}']) {
      const res = await t.server.inject({
        method: 'POST',
        url: '/v1/optional',
        headers: { 'content-type': 'application/json' },
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('validation_failed');
    }
  });

  it('keeps body defaults and transforms', async () => {
    const missing = await t.server.inject({ method: 'POST', url: '/v1/default' });
    expect(missing.statusCode).toBe(200);
    expect(missing.json()).toEqual({ note: 'default' });
    const supplied = await t.server.inject({
      method: 'POST',
      url: '/v1/default',
      payload: { note: ' x ' },
    });
    expect(supplied.statusCode).toBe(200);
    expect(supplied.json()).toEqual({ note: 'x' });
  });

  it('replays writes with the same idempotency key', async () => {
    const send = () =>
      t.server.inject({ method: 'POST', url: '/v1/count', headers: { 'idempotency-key': 'k-1' } });
    const first = await send();
    const second = await send();
    expect(second.json()).toEqual(first.json());
    expect(second.headers['idempotent-replay']).toBe('true');
    expect((await t.server.inject({ method: 'POST', url: '/v1/count' })).json().n).toBe(
      first.json().n + 1,
    );
  });

  it('hides unhandled errors from callers and reports them', async () => {
    errors.length = 0;
    const res = await t.server.inject({ url: '/v1/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'internal', messageKey: 'core.errors.internal' });
    expect(res.body).not.toContain('kaboom');
    expect(errors[0]?.report).toMatchObject({
      source: 'api',
      where: 'GET /v1/boom',
      release: 'dev',
    });
  });

  it('adds the error’s sentence in the reader’s language, so a client without the key can show it', async () => {
    const send = (url: string, lang?: string) =>
      t.server.inject({ url, ...(lang ? { headers: { 'accept-language': lang } } : {}) });
    // A module's error, filled with its details.
    const en = await send('/v1/gone');
    expect(en.statusCode).toBe(410);
    expect(en.json()).toMatchObject({
      code: 'gone',
      messageKey: 'things.errors.gone',
      message: 'The thing “lamp” is gone.',
      details: { name: 'lamp' },
    });
    expect((await send('/v1/gone', 'es-MX,es;q=0.9')).json().message).toBe(
      'La cosa «lamp» ya no está.',
    );
    // Core errors carry one too: not signed in, an unknown route, and a crash.
    const unauthenticated = (await send(`/v1/things/${ID}`, 'es')).json();
    expect(unauthenticated.message).toBe('Inicia sesión para continuar.');
    expect((await send('/v1/nope', 'es')).json().message).toBe('No lo encontramos.');
    const crash = (await send('/v1/boom')).json();
    expect(crash.message).toBe('Something went wrong on our side. Try again in a moment.');
    expect(JSON.stringify(crash)).not.toContain('kaboom');
    // No catalog has this key: no sentence, and the key stays for the client.
    const lostBody = (await send('/v1/lost')).json();
    expect(lostBody).toMatchObject({ code: 'lost', messageKey: 'things.errors.lost' });
    expect(lostBody).not.toHaveProperty('message');
  });

  it('answers unknown routes, health and the OpenAPI document', async () => {
    expect((await t.server.inject({ url: '/v1/nope' })).json().code).toBe('not_found');
    const health = await t.server.inject({ url: '/health' });
    expect(health.json()).toMatchObject({ status: 'ok', checks: { database: 'ok', redis: 'ok' } });
    const doc = (await t.server.inject({ url: '/v1/openapi.json' })).json();
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toContain('/v1/admin/things/{thingId}/archive');
  });

  it('lets the console and the app call with cookies, and any page reach OAuth and MCP without', async () => {
    const preflight = (url: string, origin: string) =>
      t.server.inject({
        method: 'OPTIONS',
        url,
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization, content-type',
        },
      });
    const admin = await preflight('/v1/ping', 'http://localhost:4301');
    expect(admin.headers['access-control-allow-origin']).toBe('http://localhost:4301');
    expect(admin.headers['access-control-allow-credentials']).toBe('true');

    // MCP Inspector signs in from its page in a browser.
    const inspector = 'http://localhost:6274';
    for (const url of [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server/v1/auth',
      '/v1/auth/oauth2/token',
      '/v1/auth/oauth2/revoke',
      '/mcp',
    ]) {
      const res = await preflight(url, inspector);
      expect(res.statusCode, url).toBe(204);
      expect(res.headers['access-control-allow-origin'], url).toBe('*');
      expect(res.headers['access-control-allow-credentials'], url).toBeUndefined();
      expect(res.headers['access-control-allow-headers'], url).toBe('authorization, content-type');
    }
    // A client reads the challenge on a 401 from the MCP server.
    const mcp = await t.server.inject({ url: '/mcp', headers: { origin: inspector } });
    expect(mcp.headers['access-control-expose-headers']).toBe('www-authenticate');
    // Everything else answers only the console and the app.
    for (const url of ['/v1/ping', '/v1/auth/sign-in/email', '/v1/auth/oauth2/consent', '/mcp/x']) {
      const res = await preflight(url, inspector);
      expect(res.headers['access-control-allow-origin'], url).toBeUndefined();
    }
  });

  it('serves only the modules it is given (a side service), with the app’s sign-in', async () => {
    const own = route({
      name: 'get_own',
      method: 'GET',
      path: '/v1/own',
      response: z.object({ who: z.string() }),
    });
    const served = defineModule({
      key: 'served',
      description: 'Served alone.',
      routes: [handle(own, async (_input, ctx) => ({ who: ctx.actor?.id ?? 'nobody' }))],
    });
    const server = await createServer(t.app, { serves: [served] });
    try {
      expect((await server.inject({ url: '/v1/own', headers: as(member) })).json()).toEqual({
        who: 'm1',
      });
      expect((await server.inject({ url: '/v1/ping' })).statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });
});

describe('redact and fakeHttp', () => {
  it('scrubs secrets and contact details', () => {
    const out = redact({
      password: 'p',
      note: 'call +1 (301) 555-0199 or jane@example.com',
      nested: { apiKey: 'x', code: 'ABC' },
    });
    expect(redact('row 01928c6e-0000-7000-8000-000000000001 failed')).toBe(
      'row 01928c6e-0000-7000-8000-000000000001 failed',
    );
    expect(redact('at node_modules/.pnpm/fastify@5.12.5/x.js')).toBe(
      'at node_modules/.pnpm/fastify@5.12.5/x.js',
    );
    expect(out).toEqual({
      password: '[redacted]',
      note: 'call [number] or [email]',
      nested: { apiKey: '[redacted]', code: '[redacted]' },
    });
  });

  it('keeps sessions, preview tokens and API keys out of logs', () => {
    const lines: string[] = [];
    const log = pino({ redact: LOG_REDACT }, { write: (line: string) => void lines.push(line) });
    const headers = {
      authorization: 'Bearer secret-1',
      cookie: 'session=secret-2',
      'x-ape-preview': 'secret-3',
      'x-api-key': 'secret-4',
      accept: 'application/json',
    };
    log.info({ req: { headers } }, 'request');
    expect(lines.join('')).not.toContain('secret-');
    expect(JSON.parse(lines[0] ?? '{}').req.headers).toEqual({
      authorization: '[redacted]',
      cookie: '[redacted]',
      'x-ape-preview': '[redacted]',
      'x-api-key': '[redacted]',
      accept: 'application/json',
    });
  });

  it("keeps an added actor kind's credential header out of logs", () => {
    const lines: string[] = [];
    const kinds = new Map([['machine', { description: 'A machine', header: 'X-Acme-Machine' }]]);
    const redact = logRedact({ registries: new Map([[ACTOR_KINDS_REGISTRY, kinds]]) });
    const log = pino({ redact }, { write: (line: string) => void lines.push(line) });
    log.info({ req: { headers: { 'x-acme-machine': 'secret-5', cookie: 'secret-6' } } }, 'request');
    expect(lines.join('')).not.toContain('secret-');
  });

  it('refuses calls nobody listed', async () => {
    const http = fakeHttp({ 'GET https://api.example.com/x': { body: { y: 1 } } });
    expect((await http.request({ url: 'https://api.example.com/x' })).json()).toEqual({ y: 1 });
    await expect(http.request({ url: 'https://elsewhere.example.com' })).rejects.toThrow(
      /no reply/,
    );
    expect(http.calls).toHaveLength(2);
  });
});

describe('composition', () => {
  it('names this release as plain x.y.z, and refuses a module that needs a later one', async () => {
    expect(BUFFCORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    const later = defineModule({
      key: 'later',
      description: 'Needs a later release.',
      requires: { buffcore: '9.0.0' },
    });
    const product = defineProduct({
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: [],
    });
    await expect(createApp({ product, env: testEnv(), modules: [later] })).rejects.toThrow(
      `Module "later" needs BuffCore 9.0.0; this is ${BUFFCORE_VERSION}`,
    );
  });
});
