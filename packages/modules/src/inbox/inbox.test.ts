import { route, zId } from '@buffcore/contracts';
import { INBOX_PRIORITIES } from '@buffcore/contracts/inbox';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from './manifest.ts';
import { openItem, resolveByRef } from './service.ts';

const submit = route({
  method: 'POST',
  path: '/v1/test/reviews',
  body: z.object({
    setId: zId,
    accountId: zId.optional(),
    priority: z.enum(INBOX_PRIORITIES).optional(),
  }),
  response: z.object({ id: zId, displayId: z.string() }),
  name: 'submit_review',
});
const approve = route({
  method: 'POST',
  path: '/v1/test/reviews/approve',
  body: z.object({ setId: zId }),
  response: z.object({ resolved: z.number() }),
  name: 'approve_review',
});

/** Test-only: a module that owns reviews, the way content will. */
const reviews = defineModule({
  key: 'reviews',
  description: 'Test helpers.',
  routes: [
    handle(submit, ({ body }, ctx) =>
      openItem(ctx, {
        kind: 'set_review',
        subject: 'Review a set',
        ref: `content_set:${body.setId}`,
        detail: { items: 2 },
        ...(body.accountId ? { accountId: body.accountId } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
      }),
    ),
    handle(approve, async ({ body }, ctx) => ({
      resolved: await resolveByRef(ctx, `content_set:${body.setId}`, 'approved'),
    })),
  ],
});

const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });

describe('inbox', () => {
  let t: TestApp;
  const open = async (body: Record<string, unknown> = {}) =>
    (
      await t.server.inject({
        method: 'POST',
        url: '/v1/test/reviews',
        payload: { setId: uuidv7(), ...body },
        headers: owner,
      })
    ).json() as { id: string; displayId: string };
  const get = (id: string, headers = owner) =>
    t.server.inject({ url: `/v1/admin/inbox/${id}`, headers });
  const list = async (query = '') =>
    (await t.server.inject({ url: `/v1/admin/inbox${query}`, headers: owner })).json();

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, reviews] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lets the owning module open an item and resolve it by ref', async () => {
    const setId = uuidv7();
    const other = await open();
    const item = await open({ setId, priority: 'high' });
    expect(item.displayId).toMatch(/^IN-[A-Z2-9]{6}$/);

    expect((await get(item.id)).json()).toMatchObject({
      kind: 'set_review',
      subject: 'Review a set',
      priority: 'high',
      status: 'open',
      ref: `content_set:${setId}`,
      detail: { items: 2 },
      assigneeId: null,
      accountId: null,
      resolvedAt: null,
    });

    const done = await t.server.inject({
      method: 'POST',
      url: '/v1/test/reviews/approve',
      payload: { setId },
      headers: owner,
    });
    expect(done.json()).toEqual({ resolved: 1 });
    expect((await get(item.id)).json()).toMatchObject({
      status: 'resolved',
      resolution: 'approved',
      resolvedBy: MINIMAL.owner.id,
    });
    expect((await get(item.id)).json().resolvedAt).toEqual(expect.any(String));
    expect((await get(other.id)).json().status).toBe('open');

    const again = await resolveByRef(t.app.ctx(), `content_set:${setId}`, 'removed');
    expect(again).toBe(0);
    expect((await get(item.id)).json().resolution).toBe('approved');
  });

  it('records the system when no one is signed in', async () => {
    const ctx = t.app.ctx();
    const ref = `content_set:${uuidv7()}`;
    await openItem(ctx, { kind: 'alert', subject: 'Disk is full', ref });
    await resolveByRef(ctx, ref, 'cleared');
    const found = (await list('?kind=alert')).items[0];
    expect(found).toMatchObject({
      resolvedBy: 'system',
      resolution: 'cleared',
      priority: 'normal',
    });
  });

  it('lists newest first with filters and cursor pages', async () => {
    const accountId = MINIMAL.account.id;
    const mine = [await open({ accountId }), await open({ accountId }), await open({ accountId })];
    await open();
    await resolveByRef(t.app.ctx(), (await get(mine[0]?.id ?? '')).json().ref, 'approved');

    const byAccount = await list(`?accountId=${accountId}`);
    expect(byAccount.items.map((i: { id: string }) => i.id).sort()).toEqual(
      mine.map((i) => i.id).sort(),
    );
    expect(byAccount.items[0]).not.toHaveProperty('detail');

    const openOnes = await list(`?accountId=${accountId}&status=open`);
    expect(openOnes.items).toHaveLength(2);
    expect((await list('?kind=nothing_like_this')).items).toEqual([]);
    // What an item is about finds it: how a module's screen opens its review.
    const about = mine[1]?.id ?? '';
    const ref = (await get(about)).json().ref;
    const byRef = await list(`?ref=${encodeURIComponent(ref)}`);
    expect(byRef.items.map((i: { id: string }) => i.id)).toEqual([about]);

    const seen: string[] = [];
    let cursor = '';
    for (;;) {
      const res = await list(`?limit=2${cursor && `&cursor=${cursor}`}`);
      seen.push(...res.items.map((i: { id: string }) => i.id));
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(6);
    expect(seen).toEqual([...seen].sort().reverse());

    const bad = await t.server.inject({ url: '/v1/admin/inbox?cursor=nope', headers: owner });
    expect(bad.statusCode).toBe(400);
  });

  it('assigns to an active operator, unassigns, and audits each change', async () => {
    const item = await open();
    const assign = (assigneeId: string | null, id = item.id, headers = owner) =>
      t.server.inject({
        method: 'POST',
        url: `/v1/admin/inbox/${id}/assign`,
        payload: { assigneeId },
        headers,
      });

    expect((await assign(MINIMAL.owner.id)).json()).toEqual({ ok: true });
    expect((await get(item.id)).json().assigneeId).toBe(MINIMAL.owner.id);
    expect((await assign(null)).json()).toEqual({ ok: true });
    expect((await get(item.id)).json().assigneeId).toBeNull();

    const rows = await t.app.orm.em
      .fork()
      .execute<{ actor_id: string; result: string; object_type: string }[]>(
        'select actor_id, result, object_type from audit_log where action = ? and object_id = ?',
        ['inbox.assign_item', item.id],
      );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ actor_id: MINIMAL.owner.id, result: 'ok', object_type: 'item' });

    const stranger = await assign(uuidv7());
    expect(stranger.statusCode).toBe(400);
    expect(stranger.json()).toMatchObject({
      code: 'assignee_invalid',
      messageKey: 'inbox.errors.assigneeInvalid',
      // The console shows this sentence: it has no catalog for module errors.
      message: "That person isn't an active operator, so they can't be assigned.",
    });
    expect((await assign(MINIMAL.owner.id, uuidv7())).statusCode).toBe(404);
    expect((await get(uuidv7())).statusCode).toBe(404);
  });

  it('is for the Owner only', async () => {
    const item = await open();
    const urls = [
      { method: 'GET', url: '/v1/admin/inbox' },
      { method: 'GET', url: `/v1/admin/inbox/${item.id}` },
      {
        method: 'POST',
        url: `/v1/admin/inbox/${item.id}/assign`,
        payload: { assigneeId: MINIMAL.owner.id },
      },
    ] as const;
    for (const req of urls) {
      const res = await t.server.inject({ ...req, headers: support });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('forbidden');
      expect((await t.server.inject(req)).statusCode).toBe(401);
    }
    expect((await get(item.id)).json().assigneeId).toBeNull();
  });

  it('answers in Spanish when asked', async () => {
    const item = await open();
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/inbox/${item.id}/assign`,
      payload: { assigneeId: uuidv7() },
      headers: { ...owner, 'accept-language': 'es' },
    });
    expect(t.app.i18n.t('es', res.json().messageKey)).toContain('operador activo');
    expect(t.app.i18n.t('en', res.json().messageKey)).toContain('active operator');
    const refused = await t.server.inject({
      url: '/v1/admin/inbox',
      headers: { ...support, 'accept-language': 'es' },
    });
    expect(t.app.i18n.t('es', refused.json().messageKey)).not.toBe(refused.json().messageKey);
  });
});
