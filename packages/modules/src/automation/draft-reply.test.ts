// Drafted replies: a report that lands in Support is marked drafting while one call writes its
// reply from the support playbook, in the reporter's language; the reply waits in AI drafts (Draft)
// and, edited and sent by the Owner, reaches the member in their language and closes the report.
// No model sees a report when the purpose's class doesn't receive what reports hold, when the
// purpose or the reply's dial is off, or when the report holds an address; a report that became a
// flag, or closed before its job ran, gets no draft. Made-up people, IDs and words only.
import { drainJobs, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxItem } from '../inbox/entities.ts';
import { setSwitch } from '../ops/switches.ts';
import { DRAFT_REPLY, draftsReplies } from './draft-reply.ts';
import { ARI, ari, ariActor, BO, bo, office, REPLY_ES, RULE } from './test/office.ts';

/** What Bo reports, which no model call, draft or email keeps. */
const WORDS = 'The plum-kettle note vanished after I saved it.';

describe('drafted replies', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const send = async (category = 'problem', text = WORDS) => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/reports',
      payload: { category, text },
      headers: bo,
    });
    expect(res.statusCode).toBe(200);
    const { id } = res.json() as { id: string };
    return t.app.orm.em.fork().findOneOrFail(InboxItem, { ref: `report:${id}` });
  };
  const draftsAbout = (itemId: string) =>
    t.app.orm.em.fork().find(InboxItem, { kind: 'ai_draft', ref: `item:${itemId}` });
  const calls = () =>
    sql<{ status: string; locale: string; input: Record<string, unknown> }>(
      'select status, locale, input from ai_calls where purpose = ? order by at',
      [DRAFT_REPLY],
    );
  const supportRow = async (itemId: string) => {
    const res = await t.server.inject({ url: '/v1/admin/reports?status=open', headers: ari });
    return (
      res.json().items as { itemId: string; drafting: boolean; noDraft: string | null }[]
    ).find((r) => r.itemId === itemId);
  };

  beforeAll(async () => {
    t = await office();
  });
  beforeAll(() => {
    vi.spyOn(t.app.redis, 'keys').mockRejectedValue(new Error('KEYS is refused'));
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await drainJobs(t.app);
    t.app.outbox.length = 0;
    await sql('delete from ai_calls');
    const counted = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}inbox:reports:*`);
    if (counted.length > 0) await t.app.redis.del(...counted);
  });

  it('drafts the reply in AI drafts; edited and sent, it reaches the member in their language and closes the report', async () => {
    const item = await send();
    expect(await supportRow(item.id)).toMatchObject({ drafting: true });
    await drainJobs(t.app);
    expect(await supportRow(item.id)).toMatchObject({ drafting: false, noDraft: null });

    const [draft] = await draftsAbout(item.id);
    expect(draft).toMatchObject({ status: 'open', subject: 'Reply to a report' });
    const page = await t.server.inject({
      url: `/v1/admin/automation/drafts/${draft?.id}`,
      headers: ari,
    });
    expect(page.json()).toMatchObject({
      action: 'inbox.reply_to_report',
      dial: 'draft',
      caller: { kind: 'agent', id: DRAFT_REPLY },
      rule: RULE,
      input: { params: { itemId: item.id }, body: { text: REPLY_ES } },
      effects: [
        'Emails the reply, in Spanish, to the member who sent the report.',
        `Closes report ${item.displayId}.`,
      ],
      audited: false,
    });
    // One call, in the reporter's language, with the playbook; its stored input keeps no words.
    const [call] = await calls();
    expect(call).toMatchObject({ status: 'ok', locale: 'es' });
    expect(call?.input).toMatchObject({ category: 'problem', reportText: '[redacted]' });
    expect(String(call?.input.playbook)).toContain(RULE.text);
    const kept = await sql<{ n: string }>(
      `select (select count(*) from ai_calls x where x::text like ?)
         + (select count(*) from inbox_items x where x::text like ?) as n`,
      ['%plum-kettle%', '%plum-kettle%'],
    );
    expect(Number(kept[0]?.n)).toBe(0);

    const edited = 'Hola, Bo:\n\nGracias por avisarnos. Lo arreglamos esta semana.';
    const sent = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/automation/drafts/${draft?.id}/approve`,
      payload: { body: { text: edited } },
      headers: ari,
    });
    expect(sent.json()).toEqual({ resolution: 'edited' });
    await drainJobs(t.app);
    expect(t.app.outbox.map((m) => [m.to, m.subject])).toEqual([
      [BO.email, 'Respuesta a tu informe en office'],
    ]);
    expect(t.app.outbox[0]?.text).toContain('Lo arreglamos esta semana.');
    expect(t.app.outbox[0]?.text).not.toContain('plum-kettle');
    // The reply runs as the agent that asked; the person who approved it closed the report (BC-D23).
    const closed = await t.app.orm.em.fork().findOneOrFail(InboxItem, { id: item.id });
    expect(closed).toMatchObject({
      status: 'resolved',
      resolution: 'replied',
      resolvedBy: ARI.id,
    });
    const decided = await t.app.orm.em.fork().findOneOrFail(InboxItem, { id: draft?.id ?? '' });
    expect(decided).toMatchObject({ resolution: 'edited', resolvedBy: ARI.id });
    // The audit log: the agent asked, the reply ran as the agent with the Owner as its approver.
    const audit = await sql<{ action: string; actor_id: string; detail: unknown }>(
      'select action, actor_id, detail from audit_log where object_id = any(array[?]::text[]) order by at',
      [[item.id, draft?.id]],
    );
    expect(audit).toEqual([
      { action: 'inbox.reply_to_report', actor_id: DRAFT_REPLY, detail: { waiting: draft?.id } },
      {
        action: 'inbox.reply_to_report',
        actor_id: DRAFT_REPLY,
        detail: { approval: draft?.id, approvedBy: ARI.id },
      },
      { action: 'automation.approve_draft', actor_id: ARI.id, detail: null },
    ]);
  });

  it('drafts nothing while the purpose is switched off or the reply’s dial is off', async () => {
    const ctx = t.app.ctx({ actor: ariActor });
    await setSwitch(ctx, DRAFT_REPLY, true);
    const killed = await send();
    await drainJobs(t.app);
    await setSwitch(ctx, DRAFT_REPLY, false);
    expect(await draftsAbout(killed.id)).toEqual([]);
    expect((await calls()).map((c) => c.status)).toEqual(['killed']);
    expect(await supportRow(killed.id)).toMatchObject({ drafting: false, noDraft: 'declined' });

    const dial = (to: string) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/admin/automation/dials/inbox.reply_to_report',
        payload: { dial: to },
        headers: ari,
      });
    expect((await dial('off')).statusCode).toBe(200);
    const off = await send();
    await drainJobs(t.app);
    expect((await dial('draft')).statusCode).toBe(200);
    expect(await draftsAbout(off.id)).toEqual([]);
    expect(await calls()).toHaveLength(1);
    expect(await supportRow(off.id)).toMatchObject({ noDraft: 'off' });
  });

  it('says a person rejected the drafted reply', async () => {
    const item = await send();
    await drainJobs(t.app);
    const [draft] = await draftsAbout(item.id);
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/automation/drafts/${draft?.id}/reject`,
      headers: ari,
    });
    expect(res.json()).toEqual({ resolution: 'rejected' });
    expect(await supportRow(item.id)).toMatchObject({ noDraft: 'rejected' });
  });

  it('leaves a report to a person when the playbook does, or when it holds an address', async () => {
    const question = await send('question', 'How do I share a note?');
    const address = await send('problem', 'Write to me at bo.made-up@example.test please.');
    await drainJobs(t.app);
    expect(await draftsAbout(question.id)).toEqual([]);
    expect(await draftsAbout(address.id)).toEqual([]);
    // The question was asked (and left to a person); the address never reached a model.
    expect((await calls()).map((c) => c.status)).toEqual(['ok']);
    expect(await supportRow(question.id)).toMatchObject({ noDraft: 'declined' });
    expect(await supportRow(address.id)).toMatchObject({ noDraft: 'declined' });
  });

  it('drafts nothing for a report that became a flag, or one closed before its job ran', async () => {
    const flag = await send('worry');
    expect(flag.kind).toBe('flag');
    const closed = await send();
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/inbox/${closed.id}/close`,
      payload: { note: 'Answered by phone.' },
      headers: ari,
    });
    expect(res.statusCode).toBe(200);
    await drainJobs(t.app);
    expect(await draftsAbout(flag.id)).toEqual([]);
    expect(await draftsAbout(closed.id)).toEqual([]);
    expect(await calls()).toEqual([]);
    const [row] = await sql<{ detail: Record<string, unknown> }>(
      'select detail from inbox_items where id = ?',
      [closed.id],
    );
    expect(row?.detail).not.toHaveProperty('drafting');
  });
});

describe('a class that doesn’t receive what reports hold', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await office({ replyClass: 'internal' });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('drafts no reply, so no model sees the report: it waits for a person', async () => {
    expect(draftsReplies(t.app)).toBe(false);
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/reports',
      payload: { category: 'problem', text: WORDS },
      headers: bo,
    });
    expect(res.statusCode).toBe(200);
    const list = await t.server.inject({ url: '/v1/admin/reports', headers: ari });
    expect(list.json().items).toEqual([
      expect.objectContaining({ drafting: false, noDraft: 'kept' }),
    ]);
    await drainJobs(t.app);
    const em = t.app.orm.em.fork();
    expect(await em.count(InboxItem, { kind: 'ai_draft' })).toBe(0);
    const [calls] = await em.execute<{ n: string }[]>('select count(*) as n from ai_calls');
    expect(Number(calls?.n)).toBe(0);
  });
});
