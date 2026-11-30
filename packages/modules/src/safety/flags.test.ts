// Safety flags: raised in the product's own transaction, listed in Safety's order (highest
// severity, then oldest), decided by a person with a note (the product hears it in the same
// transaction), opening one audited, and the migration's way back. Made-up IDs only.
import { FLAG_SEVERITIES, type FlagSeverity } from '@buffcore/contracts/inbox';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { defineModule, redact } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { InboxItem } from '../inbox/entities.ts';
import inbox from '../inbox/manifest.ts';
import { openItem } from '../inbox/service.ts';
import notifications from '../notifications/manifest.ts';
import { raiseFlag } from './flags.ts';
import safety from './manifest.ts';
import { type FlagDecision, onFlagDecided } from './points.ts';

const OWNER = uuidv7();
const owner = actAs({ kind: 'operator', id: OWNER, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });

/** What the product heard, and the flag's status inside and outside the decision's transaction. */
const heard: { flag: FlagDecision; inside?: string; outside?: string }[] = [];
let hookFails = false;

/** Test-only: the product, hearing decisions. */
const product = defineModule({
  key: 'product',
  description: 'Test helpers.',
  contributes: [
    onFlagDecided.add(async (ctx, flag) => {
      const inside = await ctx.em.findOne(InboxItem, { id: flag.itemId });
      const outside = await ctx.app.orm.em.fork().findOne(InboxItem, { id: flag.itemId });
      heard.push({
        flag,
        ...(inside && { inside: inside.status }),
        ...(outside && { outside: outside.status }),
      });
      if (hookFails) throw new Error('The product could not follow up');
    }),
  ],
});

/** A few milliseconds, so the next row is strictly newer (IDs carry the time). */
const tick = () => new Promise((resolve) => setTimeout(resolve, 3));

describe('flags', () => {
  let t: TestApp;
  const raise = (severity: FlagSeverity, more: { accountId?: string; profileId?: string } = {}) =>
    raiseFlag(t.app.ctx(), {
      type: 'distress',
      severity,
      subject: 'A worrying phrase in a session',
      ref: `session:${uuidv7()}`,
      ...more,
    });
  const list = async (query: string) => {
    const res = await t.server.inject({ url: `/v1/admin/inbox?${query}`, headers: owner });
    expect(res.statusCode).toBe(200);
    return res.json() as { items: Record<string, unknown>[]; nextCursor: string | null };
  };
  const ids = (page: { items: Record<string, unknown>[] }) => page.items.map((i) => i.id);
  const get = (id: string, headers: Record<string, string> = owner) =>
    t.server.inject({ url: `/v1/admin/inbox/${id}`, headers });
  const decide = (
    id: string,
    payload: Record<string, unknown>,
    headers: Record<string, string> = owner,
  ) => t.server.inject({ method: 'POST', url: `/v1/admin/inbox/${id}/decide`, payload, headers });
  const auditRows = (action: string, id: string) =>
    t.app.orm.em
      .fork()
      .execute<{ actor_id: string; result: string; object_type: string }[]>(
        'select actor_id, result, object_type from audit_log where action = ? and object_id = ? order by at',
        [action, id],
      );

  beforeAll(async () => {
    t = await createTestApp({
      // Notifications (safety pages through it) before the inbox, so the inbox's migrations go
      // down first.
      modules: [identity, audit, notifications, inbox, safety, product],
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    heard.length = 0;
    hookFails = false;
  });

  it('joins the product’s transaction: listed first in Safety once it commits, gone if it rolls back', async () => {
    const accountId = uuidv7();
    const low = await raise('low', { accountId });
    await tick();
    const medium = await raise('medium', { accountId });
    await openItem(t.app.ctx(), { kind: 'set_review', subject: 'Review', ref: 'x:1', accountId });
    await tick();

    const ctx = t.app.ctx();
    const high = await ctx.em.transactional(async (em) => {
      const flag = await raiseFlag(
        { ...ctx, em },
        {
          type: 'distress',
          severity: 'high',
          subject: 'A worrying phrase in a session',
          ref: 'session:found-it',
          accountId,
          detail: { score: 0.93 },
        },
      );
      // Not committed yet: nobody else sees it.
      expect(await t.app.orm.em.fork().count(InboxItem, { id: flag.id })).toBe(0);
      return flag;
    });
    expect(high.displayId).toMatch(/^IN-[A-Z2-9]{6}$/);

    const safety = await list(`kind=flag&status=open&order=severity&accountId=${accountId}`);
    expect(ids(safety)).toEqual([high.id, medium.id, low.id]);
    expect(safety.items[0]).toMatchObject({ kind: 'flag', severity: 'high', status: 'open' });
    expect(safety.items[0]).not.toHaveProperty('detail');
    expect((await get(high.id)).json().detail).toEqual({ score: 0.93, type: 'distress' });

    await expect(
      ctx.em.transactional(async (em) => {
        await raiseFlag(
          { ...ctx, em },
          { type: 'harm', severity: 'high', subject: 'Lost', ref: 'session:rolled-back' },
        );
        throw new Error('The product’s own work failed');
      }),
    ).rejects.toThrow('own work failed');
    expect(await t.app.orm.em.fork().count(InboxItem, { ref: 'session:rolled-back' })).toBe(0);
  });

  it('orders by severity, then oldest, across pages; other kinds come last; filters by severity', async () => {
    const accountId = uuidv7();
    const made: Record<string, string> = {};
    for (const name of ['low1', 'high1', 'medium1', 'high2', 'low2', 'medium2']) {
      made[name] = (await raise(name.replace(/\d/, '') as FlagSeverity, { accountId })).id;
      await tick();
    }
    const other = await openItem(t.app.ctx(), {
      kind: 'alert',
      subject: 'Disk',
      ref: 'x:2',
      accountId,
    });
    const order = ['high1', 'high2', 'medium1', 'medium2', 'low1', 'low2'].map((n) => made[n]);

    const seen: unknown[] = [];
    let cursor = '';
    for (;;) {
      const page = await list(
        `accountId=${accountId}&order=severity&limit=4${cursor && `&cursor=${cursor}`}`,
      );
      seen.push(...ids(page));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual([...order, other.id]);

    const flagsOnly = await list(`accountId=${accountId}&kind=flag&order=severity&limit=2`);
    expect(ids(flagsOnly)).toEqual(order.slice(0, 2));
    const next = await list(
      `accountId=${accountId}&kind=flag&order=severity&limit=3&cursor=${flagsOnly.nextCursor}`,
    );
    expect(ids(next)).toEqual(order.slice(2, 5));

    expect(ids(await list(`accountId=${accountId}&severity=medium`))).toEqual([
      made.medium2,
      made.medium1,
    ]);
    // Newest first stays the default, flags among other kinds.
    expect(ids(await list(`accountId=${accountId}`))[0]).toBe(other.id);

    expect(
      await decide(made.high1 ?? '', { decision: 'resolved', note: 'Handled.' }),
    ).toMatchObject({ statusCode: 200 });
    const open = await list(`accountId=${accountId}&kind=flag&status=open&order=severity`);
    expect(ids(open)).toEqual(order.slice(1));
    // A cursor whose item is gone starts nothing (the list moved): no wrong page.
    expect((await list(`order=severity&cursor=${uuidv7()}`)).items).toEqual([]);
    expect(FLAG_SEVERITIES).toEqual(['low', 'medium', 'high']);
  });

  it('decides with a required note, tells the product in the same transaction, and closes it', async () => {
    const accountId = uuidv7();
    const profileId = uuidv7();
    const flag = await raise('high', { accountId, profileId });
    const ref = (await get(flag.id)).json().ref as string;

    for (const body of [
      { decision: 'resolved' },
      { decision: 'resolved', note: '   ' },
      { decision: 'escalate', note: 'Told the family.' },
      { decision: 'resolved', note: 'x'.repeat(2001) },
    ]) {
      const res = await decide(flag.id, body);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('validation_failed');
    }

    hookFails = true;
    expect((await decide(flag.id, { decision: 'resolved', note: 'Looked.' })).statusCode).toBe(500);
    expect((await get(flag.id)).json()).toMatchObject({ status: 'open', resolution: null });
    expect((await get(flag.id)).json()).not.toHaveProperty('note');
    hookFails = false;
    heard.length = 0;

    const note = 'Checked the session: a phrase from a game, not a worry.';
    const done = await decide(flag.id, { decision: 'not_a_concern', note: `  ${note} ` });
    expect(done.json()).toEqual({ ok: true });
    expect(heard).toEqual([
      {
        flag: {
          itemId: flag.id,
          type: 'distress',
          severity: 'high',
          decision: 'not_a_concern',
          ref,
          accountId,
          profileId,
        },
        // The product's hook runs inside the decision: it sees the flag closed; nobody else does yet.
        inside: 'resolved',
        outside: 'open',
      },
    ]);
    const item = (await get(flag.id)).json();
    expect(item).toMatchObject({
      status: 'resolved',
      resolution: 'not_a_concern',
      resolvedBy: OWNER,
      note,
    });
    expect(item.resolvedAt).toEqual(expect.any(String));

    const again = await decide(flag.id, { decision: 'resolved', note: 'Me too.' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({
      code: 'flag_decided',
      message: 'Someone already decided this flag. Open it again to see how.',
    });
    const esAgain = await decide(
      flag.id,
      { decision: 'resolved', note: 'Yo también.' },
      {
        ...owner,
        'accept-language': 'es',
      },
    );
    expect(esAgain.json().message).toContain('ya decidió');
    expect(heard).toHaveLength(1);
    expect((await get(flag.id)).json().note).toBe(note);
    // Marked under a name no other row uses: logs and stored AI payloads drop it, and other
    // modules' `note` keys (a reviewer's note to AI QA) stay.
    expect(redact({ decisionNote: note, note: 'Shorter, please.' })).toEqual({
      decisionNote: '[redacted]',
      note: 'Shorter, please.',
    });

    const decisions = await auditRows('safety.decide_flag', flag.id);
    expect(decisions.filter((r) => r.result === 'ok')).toEqual([
      { actor_id: OWNER, result: 'ok', object_type: 'item' },
    ]);
  });

  it('decides only flags, and only for the Owner', async () => {
    const review = await openItem(t.app.ctx(), { kind: 'set_review', subject: 'Set', ref: 'x:3' });
    expect((await decide(review.id, { decision: 'resolved', note: 'No.' })).statusCode).toBe(404);
    expect((await get(review.id)).json().status).toBe('open');
    expect((await decide(uuidv7(), { decision: 'resolved', note: 'No.' })).statusCode).toBe(404);

    const flag = await raise('medium');
    const refused = await decide(flag.id, { decision: 'resolved', note: 'No.' }, support);
    expect(refused.statusCode).toBe(403);
    expect((await decide(flag.id, { decision: 'resolved', note: 'No.' }, {})).statusCode).toBe(401);
    expect((await get(flag.id)).json().status).toBe('open');
    expect(heard).toEqual([]);
  });

  it('audits opening a flag, not other kinds; the note shows on the item, never in the list', async () => {
    const accountId = uuidv7();
    const flag = await raise('low', { accountId });
    await decide(flag.id, { decision: 'resolved', note: 'Spoke with the family.' });
    const review = await openItem(t.app.ctx(), {
      kind: 'set_review',
      subject: 'Set',
      ref: 'x:4',
      accountId,
    });
    const READ = 'inbox.get_item';

    const opened = (await get(flag.id)).json();
    expect(opened).toMatchObject({ audited: true, note: 'Spoke with the family.' });
    await get(flag.id);
    expect(await auditRows(READ, flag.id)).toEqual([
      { actor_id: OWNER, result: 'ok', object_type: 'item' },
      { actor_id: OWNER, result: 'ok', object_type: 'item' },
    ]);

    const plain = (await get(review.id)).json();
    expect(plain.audited).toBe(false);
    expect(plain).not.toHaveProperty('note');
    expect(plain).not.toHaveProperty('severity');
    expect(await auditRows(READ, review.id)).toEqual([]);

    expect((await get(flag.id, support)).statusCode).toBe(403);
    expect(await auditRows(READ, flag.id)).toHaveLength(2);

    for (const row of (await list(`accountId=${accountId}`)).items) {
      expect(row).not.toHaveProperty('note');
      expect(row).not.toHaveProperty('detail');
    }
  });

  // Last: it takes the columns away and puts them back.
  it('migrates severity and note down and up again', async () => {
    const em = t.app.orm.em.fork();
    const columns = async () =>
      (
        await em.execute<{ column_name: string }[]>(
          "select column_name from information_schema.columns where table_name = 'inbox_items' and column_name in ('severity', 'decision_note') order by column_name",
        )
      ).map((c) => c.column_name);
    expect(await columns()).toEqual(['decision_note', 'severity']);
    // Reports (0003) came after flags: they go first and come back after.
    expect(await migrateDown(em, t.app.migrationSets())).toBe('inbox/0003-reports');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('inbox/0002-flags');
    expect(await columns()).toEqual([]);
    expect(await em.count(InboxItem, { kind: 'set_review' })).toBeGreaterThan(0);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'inbox/0002-flags',
      'inbox/0003-reports',
    ]);
    expect(await columns()).toEqual(['decision_note', 'severity']);
    await expect(
      em.execute(
        "insert into inbox_items (id, display_id, kind, subject, ref, detail, created_at, severity) values (?, 'IN-BADSEV', 'flag', 's', 'r', '{}', now(), 'urgent')",
        [uuidv7()],
      ),
    ).rejects.toThrow(/inbox_items_severity_check/);
  });
});
