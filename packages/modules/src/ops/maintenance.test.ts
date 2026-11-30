import type { AddressInfo } from 'node:net';
import { route, zId } from '@buffcore/contracts';
import { LiveSessionStart } from '@buffcore/contracts/realtime';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { jar, testMail } from '../identity/testing.ts';
import { defineRealtime } from '../realtime/config.ts';
import { realtimeModule } from '../realtime/manifest.ts';
import { startSession } from '../realtime/sessions.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../shared/test/kinds.ts';
import ops from './manifest.ts';
import { SWITCH_CACHE_MS } from './switches.ts';

const realtime = defineRealtime({ path: '/v1/test/live', messages: [], ticketSeconds: 60 });

/** A product's start route, open to members and to devices in profile mode: it hands out tickets. */
const start = route({
  method: 'POST',
  path: '/v1/test/sessions',
  body: z.object({ profileId: zId.optional() }),
  response: LiveSessionStart,
  actors: ['device', 'profile'],
  name: 'start_session',
});

/** Test-only: the start route. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [handle(start, ({ body }, ctx) => startSession(ctx, body))],
});

const OWNER_ID = uuidv7();
const owner = actAs({ kind: 'operator', id: OWNER_ID, roles: ['owner'] });
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [] });
const ACCOUNT = uuidv7();
const device = actAs(deviceOn(uuidv7(), ACCOUNT));
const profile = actAs(profileOn(uuidv7(), ACCOUNT, uuidv7()));
const preview = actAs({ kind: 'member', id: OWNER_ID, accountIds: [], preview: {} });
const origin = { origin: 'http://localhost:4301' };

describe('maintenance mode (the `apps` switch)', () => {
  let t: TestApp;
  let port: number;
  const get = (url: string, headers: Record<string, string> = {}) =>
    t.server.inject({ url, headers });
  const post = (url: string, payload?: object, headers: Record<string, string> = {}) =>
    t.server.inject({ method: 'POST', url, headers: { ...origin, ...headers }, payload });
  const appsOff = (backBy?: string) =>
    post(
      `/v1/admin/ops/switches/apps/off${backBy ? `?backBy=${encodeURIComponent(backBy)}` : ''}`,
      undefined,
      owner,
    );
  const appsOn = () => post('/v1/admin/ops/switches/apps/on', undefined, owner);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        ops,
        testMail,
        realtimeModule(realtime),
        testing,
        deviceKindsModule,
      ],
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    port = (t.server.server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await appsOn();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('answers member, device and profile routes 503 in the reader’s language, with the back-by time', async () => {
    expect((await get('/v1/me', member)).statusCode).toBe(200);
    const backBy = new Date(Date.now() + 2 * 3600_000);
    backBy.setUTCSeconds(0, 0);
    const off = await appsOff(backBy.toISOString());
    expect(off.json()).toMatchObject({ key: 'apps', off: true, backBy: backBy.toISOString() });

    const res = await get('/v1/me', { ...member, 'accept-language': 'es' });
    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body).toMatchObject({
      code: 'maintenance',
      messageKey: 'ops.errors.maintenance',
      details: { backBy: backBy.toISOString() },
    });
    expect(body.message).toMatch(
      /^Estamos haciendo mantenimiento\. Volvemos a más tardar el .+UTC/,
    );
    const seconds = Number(res.headers['retry-after']);
    expect(seconds).toBeGreaterThan(7000);
    expect(seconds).toBeLessThanOrEqual(7200);

    const english = (await get('/v1/me', member)).json();
    expect(english.message).toMatch(/^We're doing some maintenance\. We'll be back by .+UTC\.$/);
    for (const who of [device, profile]) {
      expect((await post('/v1/test/sessions', {}, who)).statusCode).toBe(503);
    }
    // A preview in the console shows what the app shows.
    expect((await get('/v1/me', preview)).statusCode).toBe(503);
  });

  it('without a back-by time, says only to try again soon', async () => {
    await appsOff();
    const res = await get('/v1/me', member);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      code: 'maintenance',
      messageKey: 'ops.errors.maintenance',
      message: "We're doing some maintenance. Please try again soon.",
      requestId: expect.any(String),
    });
    expect(res.headers['retry-after']).toBeUndefined();
  });

  it('keeps the console, sign-in, password reset, health and the public route working', async () => {
    const backBy = new Date(Date.now() + 3600_000).toISOString();
    await appsOff(backBy);

    expect((await get('/v1/admin/ops/switches', owner)).statusCode).toBe(200);
    expect((await get('/health')).statusCode).toBe(200);
    expect((await get('/v1/maintenance')).json()).toEqual({ maintenance: true, backBy });
    expect((await get('/v1/maintenance', device)).statusCode).toBe(200);

    const signIn = await post('/v1/auth/sign-in/email', {
      email: MINIMAL.member.email,
      password: MINIMAL.member.password,
    });
    expect(signIn.statusCode).toBe(200);
    const reset = await post('/v1/auth/email-otp/request-password-reset', {
      email: MINIMAL.member.email,
    });
    expect(reset.statusCode).toBe(200);
    // The member is signed in, but the app's routes wait for the apps.
    const memberCookies = jar();
    memberCookies.take(signIn.headers['set-cookie']);
    expect((await get('/v1/me', { cookie: memberCookies.header() })).statusCode).toBe(503);

    // The Owner signed in to the console reads `/v1/me` as before.
    const ownerIn = await post('/v1/auth/sign-in/email', {
      email: MINIMAL.owner.email,
      password: MINIMAL.owner.password,
    });
    const ownerCookies = jar();
    ownerCookies.take(ownerIn.headers['set-cookie']);
    const me = await get('/v1/me', { cookie: ownerCookies.header() });
    expect(me.statusCode).toBe(200);
  });

  it('refuses live-session tickets, and a ticket taken before can’t open a socket', async () => {
    const started = (await post('/v1/test/sessions', {}, member)).json() as LiveSessionStart;
    await appsOff();
    expect((await post('/v1/test/sessions', {}, member)).statusCode).toBe(503);
    const renew = await post(`/v1/realtime/sessions/${started.sessionId}/ticket`, {}, member);
    expect(renew.statusCode).toBe(503);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/test/live?ticket=${started.wsTicket}`);
    const opened = await new Promise<boolean>((resolve) => {
      ws.addEventListener('open', () => resolve(true));
      ws.addEventListener('error', () => resolve(false));
    });
    ws.close();
    expect(opened).toBe(false);
  });

  it('is on again within the switch cache when another instance turns it on', async () => {
    await appsOff();
    expect((await get('/v1/me', member)).statusCode).toBe(503);
    await t.app.orm.em.fork().execute("update ops_switches set off = false where key = 'apps'");
    expect((await get('/v1/me', member)).statusCode).toBe(503);
    expect((await get('/v1/maintenance')).json()).toEqual({ maintenance: true, backBy: null });
    const later = Date.now() + SWITCH_CACHE_MS + 1;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    expect((await get('/v1/me', member)).statusCode).toBe(200);
    expect((await get('/v1/maintenance')).json()).toEqual({ maintenance: false, backBy: null });
  });

  it('is switched off only by the Owner in the console, audited, and on clears the time', async () => {
    const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
    expect((await post('/v1/admin/ops/switches/apps/off', undefined, support)).statusCode).toBe(
      403,
    );
    const mcp = actAs({
      kind: 'operator',
      id: OWNER_ID,
      roles: ['owner'],
      via: 'mcp',
      credentialId: 'client-1',
    });
    expect((await post('/v1/admin/ops/switches/apps/off', undefined, mcp)).statusCode).toBe(403);
    expect((await get('/v1/maintenance')).json()).toEqual({ maintenance: false, backBy: null });

    await appsOff(new Date(Date.now() + 3600_000).toISOString());
    const rows = await t.app.orm.em
      .fork()
      .execute(
        "select actor_id, object_id, result from audit_log where action = 'ops.switch_off' and result = 'ok'",
      );
    expect(rows).toContainEqual({ actor_id: OWNER_ID, object_id: 'apps', result: 'ok' });
    const on = (await appsOn()).json();
    expect(on).toMatchObject({ key: 'apps', off: false });
    expect(on.backBy).toBeUndefined();
    expect((await get('/v1/me', member)).statusCode).toBe(200);
  });
});
