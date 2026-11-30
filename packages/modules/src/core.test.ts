import { defineProduct } from '@buffcore/config';
import { ok, route } from '@buffcore/contracts';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule, enqueue, handle } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from './audit/manifest.ts';
import errors from './errors/manifest.ts';
import { topFrames } from './errors/service.ts';
import events from './events/manifest.ts';
import { emit } from './events/service.ts';
import { closeAuth } from './identity/auth.ts';
import identity from './identity/manifest.ts';
import { MINIMAL } from './identity/seeds.ts';
import { buffcoreModules } from './index.ts';
import ops from './ops/manifest.ts';

const boom = route({
  method: 'GET',
  path: '/v1/test/boom',
  access: 'public',
  response: ok,
  name: 'trigger_boom',
});

/** Test-only: a route that fails with personal data in the message. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [
    handle(boom, async () => {
      throw new TypeError('lookup failed for jane@example.com');
    }),
  ],
  events: { lesson_finished: { props: { minutes: 'number', mode: ['typed', 'tap'] } } },
  jobs: [
    {
      name: 'testing.boom',
      run: async () => {
        throw new RangeError('the job broke');
      },
    },
  ],
});

const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });

describe('events and errors', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, events, errors, ops, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('accepts declared events with typed props, rejects the rest, and ignores retried duplicates', async () => {
    const app = { surface: 'web', version: '1.0.0', platform: 'web', locale: 'es-US' };
    const id = uuidv7();
    const batch = [
      {
        id,
        name: 'lesson_finished',
        at: new Date().toISOString(),
        app,
        props: { minutes: 12, mode: 'typed' },
      },
      {
        id: uuidv7(),
        name: 'lesson_finished',
        at: new Date().toISOString(),
        app,
        props: { minutes: 'twelve' },
      },
      { id: uuidv7(), name: 'mystery_happened', at: new Date().toISOString(), app, props: {} },
    ];
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/events',
      payload: { events: batch },
    });
    expect(res.json()).toEqual({ accepted: 1, rejected: 2 });
    await t.server.inject({ method: 'POST', url: '/v1/events', payload: { events: [batch[0]] } });
    const rows = await t.app.orm.em
      .fork()
      .execute<{ locale: string }[]>('select locale from events where id = ?', [id]);
    expect(rows).toEqual([{ locale: 'es-US' }]);
    await expect(emit(t.app.ctx(), 'not_declared')).rejects.toThrow(/not declared/);
    await emit(t.app.ctx(), 'app_opened');
  });

  it('captures, scrubs and groups server errors, and emails the Owner once', async () => {
    const first = await t.server.inject({ url: '/v1/test/boom' });
    expect(first.json().code).toBe('internal');
    await t.server.inject({ url: '/v1/test/boom' });

    const list = (await t.server.inject({ url: '/v1/admin/errors', headers: owner })).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      source: 'api',
      where: 'GET /v1/test/boom',
      count: 2,
      status: 'open',
    });
    expect(list.items[0].title).toBe('TypeError: lookup failed for [email]');

    const detail = (
      await t.server.inject({ url: `/v1/admin/errors/${list.items[0].id}`, headers: owner })
    ).json();
    expect(detail.events).toHaveLength(2);
    expect(detail.events[0].requestId).toBeTruthy();
    expect(JSON.stringify(detail)).not.toContain('jane@example.com');

    const alerts = t.app.outbox.filter((m) => m.template === 'emails.errorAlert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.to).toBe(MINIMAL.owner.email);
    expect(alerts[0]?.text).toContain('/operations/errors/');
  });

  it('takes reports from the apps, and resolving then seeing it again reopens the group', async () => {
    const report = {
      source: 'web',
      type: 'ReferenceError',
      message: 'x is not defined',
      stack: 'ReferenceError: x is not defined\n    at Lesson (app/lesson.tsx:10:5)',
      release: 'v0.1.0',
      where: 'lesson',
    };
    expect(
      (await t.server.inject({ method: 'POST', url: '/v1/errors', payload: report })).json(),
    ).toEqual({ ok: true });
    const web = (await t.server.inject({ url: '/v1/admin/errors', headers: owner }))
      .json()
      .items.find((g: { source: string }) => g.source === 'web');
    expect(web).toMatchObject({ title: 'ReferenceError: x is not defined', lastRelease: 'v0.1.0' });

    await t.server.inject({
      method: 'POST',
      url: `/v1/admin/errors/${web.id}/status`,
      payload: { status: 'resolved' },
      headers: owner,
    });
    const resolved = (
      await t.server.inject({ url: '/v1/admin/errors?status=resolved', headers: owner })
    ).json();
    expect(resolved.items.map((g: { id: string }) => g.id)).toContain(web.id);

    await t.server.inject({ method: 'POST', url: '/v1/errors', payload: report });
    const reopened = (
      await t.server.inject({ url: `/v1/admin/errors/${web.id}`, headers: owner })
    ).json();
    expect(reopened.group).toMatchObject({ status: 'open', count: 2 });
  });

  it('shows the environment to the Owner, without secrets', async () => {
    const res = (await t.server.inject({ url: '/v1/admin/environment', headers: owner })).json();
    expect(res).toMatchObject({
      environment: 'test',
      product: { name: 'test' },
      aiMode: 'fixture',
      email: 'outbox',
    });
    expect(res.modules.map((m: { key: string }) => m.key)).toContain('ops');
    expect(JSON.stringify(res)).not.toMatch(/secret|password|postgres:\/\//i);
    // Outside tests, email goes to files in development, and nowhere in production until a
    // service is on.
    const environment = ops.routes?.find((r) => r.route.path === '/v1/admin/environment');
    for (const [APE_ENV, email] of [
      ['development', 'files'],
      ['production', 'none'],
    ]) {
      const ctx = { app: { ...t.app, env: { ...t.app.env, APE_ENV } } } as never;
      expect(await environment?.handler({} as never, ctx)).toMatchObject({ email });
    }
  });

  it('keeps at least one active Owner', async () => {
    const res = await t.server.inject({
      method: 'PATCH',
      url: `/v1/admin/operators/${MINIMAL.owner.id}`,
      payload: { status: 'disabled' },
      headers: owner,
    });
    expect(res.json()).toMatchObject({
      code: 'last_owner',
      messageKey: 'identity.errors.lastOwner',
    });
  });

  it('lets the admin console send PATCH across origins', async () => {
    const res = await t.server.inject({
      method: 'OPTIONS',
      url: `/v1/admin/operators/${MINIMAL.owner.id}`,
      headers: { origin: 'http://localhost:4301', 'access-control-request-method': 'PATCH' },
    });
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
  });

  it('shows a failing job in Operations › Errors as a worker error', async () => {
    await enqueue(t.app.ctx(), 'testing.boom');
    await expect(drainJobs(t.app)).rejects.toThrow('the job broke');
    const list = (await t.server.inject({ url: '/v1/admin/errors', headers: owner })).json();
    expect(list.items).toContainEqual(
      expect.objectContaining({ source: 'worker', where: 'testing.boom', count: 1 }),
    );
  });

  it('fingerprints by function and file, not line numbers', () => {
    const a = topFrames(
      'Error: x\n    at load (C:\\app\\src\\lesson.ts:10:5)\n    at node:internal/x:1:1',
    );
    const b = topFrames('Error: x\n    at load (/srv/app/src/lesson.ts:99:1)');
    expect(a).toEqual(['load@lesson.ts']);
    expect(b).toEqual(a);
  });
});

/** A product that turns no feature on: the core works alone (TESTING.md, features on and off). */
describe('the core alone', () => {
  const bare = defineProduct({
    name: 'bare',
    buffcore: '0.2.0',
    platforms: ['web'],
    locales: ['en'],
    features: [],
  });
  const member = actAs({
    kind: 'member',
    id: MINIMAL.member.id,
    accountIds: [MINIMAL.account.id],
  });
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(bare), testing], product: bare });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('is the core modules, with their tables and none of the features’', async () => {
    expect(t.app.modules.map((m) => m.key)).toEqual([
      ...['identity', 'audit', 'events', 'errors', 'ops', 'inbox', 'rules', 'content'],
      ...['notifications', 'privacy'],
      'testing',
    ]);
    const tables = await t.app.orm.em
      .fork()
      .execute<{ inbox: string | null; content: string | null; profiles: string | null }[]>(
        "select to_regclass('inbox_items') as inbox, to_regclass('content_sets') as content, to_regclass('profiles') as profiles",
      );
    expect(tables).toEqual([{ inbox: 'inbox_items', content: 'content_sets', profiles: null }]);
  });

  it('serves members and the Owner, and has no routes for features that are off', async () => {
    const get = (url: string, headers: Record<string, string>) =>
      t.server.inject({ url, headers }).then((res) => res.statusCode);
    expect(await get('/v1/me', member)).toBe(200);
    expect(await get('/v1/admin/inbox', owner)).toBe(200);
    const set = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/content/sets',
      payload: { kind: 'tips', title: 'A first set' },
      headers: owner,
    });
    expect(set.json()).toMatchObject({ kind: 'tips', state: 'drafting' });
    expect(await get(`/v1/accounts/${MINIMAL.account.id}/profiles`, member)).toBe(404);
    expect(await get('/v1/admin/profiles', owner)).toBe(404);
    expect(await get('/v1/admin/ai/calls', owner)).toBe(404);
  });
});
