// A refreshed sensitive read (`auditOnce`): one row per person, route and state within its window,
// on the real audit log; denials, errors, explicit rows and routes without the option as before.
import { route, zId } from '@buffcore/contracts';
import { AppError, type AuditEntry, defineModule, handle } from '@buffcore/server';
import { actAs, anotherInstance, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from './manifest.ts';

const change = route({
  method: 'GET',
  path: '/v1/admin/changes/:changeId',
  params: z.object({ changeId: zId }),
  response: z.object({ version: z.number() }),
  roles: ['support'],
  audit: 'sensitive-read',
  name: 'read_change',
  mcp: true,
});
const plain = route({ ...change, path: '/v1/admin/plain/:changeId', name: 'read_plain' });
/** The same read for a kind a package adds and doesn't read as people: a machine. */
const kioskChange = route({
  ...change,
  path: '/v1/kiosk/changes/:changeId',
  name: 'kiosk_read_change',
  roles: undefined,
  mcp: undefined,
  actors: ['kiosk'],
});
/** A careless key: the version alone, with no ID. */
const careless = route({ ...change, path: '/v1/admin/careless/:changeId', name: 'read_careless' });

let version = 1;
let fail = false;
let explicit = false;
const changes = defineModule({
  key: 'changes',
  description: 'Pending changes a screen refreshes.',
  routes: [
    handle(
      change,
      async (_req, ctx) => {
        if (fail) throw new AppError('conflict');
        if (explicit)
          // Even an explicit row that names a key the way the pipeline does is written.
          await ctx.app.hooks.call('server.audit', ctx, {
            action: 'changes.explicit',
            result: 'ok',
            once: { key: 'same', seconds: 300 },
          } as AuditEntry);
        return { version };
      },
      { auditOnce: { key: (result, req) => `${req.params.changeId}:${result.version}` } },
    ),
    handle(plain, async () => ({ version })),
    handle(kioskChange, async () => ({ version }), {
      auditOnce: { key: (result, req) => `${req.params.changeId}:${result.version}` },
    }),
    handle(careless, async () => ({ version }), {
      auditOnce: { key: (result) => String(result.version) },
    }),
  ],
});

const ID = '0190a5d2-7c4e-7000-8000-000000000001';
const OTHER = '0190a5d2-7c4e-7000-8000-000000000002';
const support = { kind: 'operator' as const, id: 'ana', roles: ['support'] };

describe('a refreshed sensitive read is audited once per person and state', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [audit, changes] });
  });
  afterAll(() => t?.close());
  beforeEach(async () => {
    version = 1;
    fail = false;
    explicit = false;
    await t.app.orm.em.fork().execute('delete from audit_log');
  });

  const read = (actor: object = support, path = `/v1/admin/changes/${ID}`, on = t) =>
    on.server.inject({ method: 'GET', url: path, headers: actAs(actor as typeof support) });
  const rows = () =>
    t.app.orm.em
      .fork()
      .execute<{ action: string; actor_id: string; result: string }[]>(
        'select action, actor_id, result from audit_log order by at, id',
      );

  it('writes one row for repeated reads of an unchanged state by one person', async () => {
    for (let i = 0; i < 4; i++) expect((await read()).statusCode).toBe(200);
    expect(await rows()).toEqual([
      { action: 'changes.read_change', actor_id: 'ana', result: 'ok' },
    ]);
  });

  it('writes another when the state changes, and each person their own', async () => {
    await read();
    version = 2;
    await read();
    await read();
    await read({ ...support, id: 'ben' });
    await read({ ...support, id: 'ben' });
    expect((await rows()).map((r) => r.actor_id)).toEqual(['ana', 'ana', 'ben']);
  });

  it('writes a new one once the window has passed', async () => {
    await read();
    await t.app.orm.em.fork().execute(`update audit_log set at = at - interval '301 seconds'`);
    await read();
    expect(await rows()).toHaveLength(2);
  });

  it('shares the window with a second API process', async () => {
    const second = await anotherInstance(t, [audit, changes]);
    try {
      await Promise.all([read(), read(support, `/v1/admin/changes/${ID}`, second), read()]);
    } finally {
      await second.close();
    }
    expect(await rows()).toHaveLength(1);
  });

  it('audits a denied call and a failed one every time', async () => {
    await read();
    await read({ ...support, roles: [] });
    await read({ ...support, roles: [] });
    fail = true;
    await read();
    await read();
    expect((await rows()).map((r) => r.result)).toEqual([
      'ok',
      'denied',
      'denied',
      'error',
      'error',
    ]);
  });

  it('never drops an explicit row the handler writes', async () => {
    explicit = true;
    await read();
    await read();
    expect((await rows()).map((r) => r.action)).toEqual([
      'changes.explicit',
      'changes.read_change',
      'changes.explicit',
    ]);
  });

  it('leaves a sensitive read without the option audited on every call', async () => {
    for (let i = 0; i < 3; i++) await read(support, `/v1/admin/plain/${ID}`);
    expect(await rows()).toHaveLength(3);
  });

  it('never merges a read through a door or a credential with a screen read', async () => {
    await read();
    await read({ ...support, via: 'mcp', credentialId: 'c1' });
    await read({ ...support, via: 'mcp', credentialId: 'c1' });
    await read({ ...support, via: 'api-key', credentialId: 'c2' });
    await read();
    const vias = await t.app.orm.em
      .fork()
      .execute<{ via: string | null }[]>('select via from audit_log order by at, id');
    expect(vias.map((r) => r.via)).toEqual([null, 'mcp:c1', 'mcp:c1', 'api-key:c2']);
  });

  it('never drops the first read of another object under a careless key', async () => {
    for (const id of [ID, OTHER, ID, OTHER]) await read(support, `/v1/admin/careless/${id}`);
    const objects = await t.app.orm.em
      .fork()
      .execute<{ object_id: string }[]>('select object_id from audit_log order by at, id');
    expect(objects.map((r) => r.object_id)).toEqual([ID, OTHER]);
  });

  it('writes a row for each read by a machine kind a package adds', async () => {
    const kiosk = { kind: 'kiosk', id: 'k1' };
    for (let i = 0; i < 3; i++) {
      expect((await read(kiosk, `/v1/kiosk/changes/${ID}`)).statusCode).toBe(200);
    }
    expect((await rows()).map((r) => r.actor_id)).toEqual(['k1', 'k1', 'k1']);
  });
});
