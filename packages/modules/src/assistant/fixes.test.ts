import type { AssistantAsk, AssistantOutput, AssistantPlan } from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import type { Actor, Ctx } from '@buffcore/server';
import { actAs, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiConfig } from '../ai/index.ts';
import { Account, AccountMember, closeAuth, Operator } from '../identity/index.ts';
import { RETENTION_DEFAULTS } from '../privacy/config.ts';
import { onExportAccount, onRetention } from '../privacy/index.ts';
import { approvalItem, approve } from '../rules/index.ts';
import { completeWaitingStep } from './decided.ts';
import { AssistantAskEntity } from './entity.ts';
import { RUN_PLAN } from './plan-record.ts';
import { settle } from './run-state.ts';
import { assistantApp, owner, support } from './test/app.ts';
import { planActions, sent } from './test/plan-actions.ts';

type Draft = NonNullable<AssistantOutput['plan']>['steps'][number];
const step = (actionKey = 'library.plan_send'): Draft => ({
  actionKey,
  input: { body: { text: 'PRIVATE INPUT', recipients: ['one', 'two'] } },
  summary: 'A step',
  when: { kind: 'now' },
});

describe('AO5 check fixes', () => {
  let t: TestApp;
  const post = (id: string, path: string, payload?: unknown, actor = support) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/admin/assistant/asks/${id}/${path}`,
      headers: actAs(actor),
      ...(payload ? { payload } : {}),
    });
  const read = async (id: string) =>
    (await t.app.orm.em.fork().findOneOrFail(AssistantAskEntity, { id })).askPlan as AssistantPlan;
  async function make(steps = [step(), step()]) {
    const em = t.app.orm.em.fork();
    const row = em.create(AssistantAskEntity, {
      operatorId: support.id,
      askText: 'Plan',
      state: 'answered',
      askAnswer: {
        text: 'Answer',
        reads: [],
        plan: {
          title: 'Plan',
          steps: steps.map((s) => ({ ...s, state: 'proposed' as const, reason: null })),
        },
      },
    });
    await em.flush();
    const response = await post(row.id, 'plan');
    expect(response.statusCode, response.body).toBe(200);
    return response.json<AssistantAsk>();
  }
  async function approved(steps?: Draft[]) {
    const ask = await make(steps);
    const response = await post(ask.id, 'approve');
    expect(response.statusCode, response.body).toBe(200);
    return response.json<AssistantAsk>();
  }
  beforeAll(async () => {
    t = await assistantApp([], true, ['content'], planActions);
  });
  beforeEach(() => sent.mockClear());
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it('refuses times past retention at edit and approval, including a model draft', async () => {
    const ask = await make([step()]);
    const at = new Date(Date.parse(ask.createdAt) + 30 * 86400000 + 1).toISOString();
    const edited = await post(ask.id, `steps/${ask.plan?.steps[0]?.id}`, {
      input: step().input,
      when: { kind: 'at', at },
    });
    expect(edited.statusCode).toBe(409);
    expect(edited.json().messageKey).toBe('assistant.errors.retention_time');
    const draft = await make([
      { ...step(), when: { kind: 'at', at: new Date(Date.now() + 31 * 86400000).toISOString() } },
    ]);
    expect((await post(draft.id, 'approve')).statusCode).toBe(409);
    expect(sent).not.toHaveBeenCalled();
  });

  it('retains running and waiting asks past 30 days, then deletes them when ended or discarded', async () => {
    const em = t.app.orm.em.fork();
    const ids = new Map<string, string>();
    for (const stage of ['running', 'waiting', 'done', 'stopped', 'discarded'] as const) {
      const ask = await make([step()]);
      ids.set(stage, ask.id);
      await em.nativeUpdate(
        AssistantAskEntity,
        { id: ask.id },
        {
          createdAt: new Date(Date.now() - 31 * 86400000),
          askPlan: stage === 'discarded' ? null : { ...(ask.plan as AssistantPlan), stage },
        },
      );
    }
    await onRetention.call(t.app, t.app.ctx(), RETENTION_DEFAULTS);
    for (const [stage, id] of ids)
      expect(await em.count(AssistantAskEntity, { id })).toBe(
        ['running', 'waiting'].includes(stage) ? 1 : 0,
      );
    for (const stage of ['running', 'waiting']) {
      const id = ids.get(stage) ?? '';
      const plan = await read(id);
      await em.nativeUpdate(AssistantAskEntity, { id }, { askPlan: { ...plan, stage: 'stopped' } });
    }
    await onRetention.call(t.app, t.app.ctx(), RETENTION_DEFAULTS);
    expect(await em.count(AssistantAskEntity, { id: { $in: [...ids.values()] } })).toBe(0);
  });

  it('supplies described body fields, and refuses changing recipients or addressing', async () => {
    const ask = await make([
      {
        ...step(),
        input: {
          params: { keep: 'address' },
          body: { text: 'Before', subject: 'A subject', recipients: ['one'] },
        },
      },
    ]);
    expect(ask.plan?.steps[0]?.fields).toEqual([
      { key: 'text', label: 'Message', kind: 'string', long: true },
      { key: 'subject', label: 'Subject', kind: 'string', long: false },
      { key: 'reply_to', label: 'Reply to', kind: 'string', long: false },
    ]);
    const id = ask.plan?.steps[0]?.id;
    for (const input of [
      { params: { keep: 'changed' }, body: { text: 'After', recipients: ['one'] } },
      { params: { keep: 'address' }, body: { text: 'After', recipients: ['other'] } },
    ])
      expect((await post(ask.id, `steps/${id}`, { input, when: { kind: 'now' } })).statusCode).toBe(
        409,
      );
  });

  it.each([false, true])(
    'a delayed step runs only when due and rechecks lost access: %s',
    async (lost) => {
      const at = Date.now() + 60000;
      const ask = await approved([
        { ...step(), when: { kind: 'at', at: new Date(at).toISOString() } },
      ]);
      await drainJobs(t.app);
      expect(sent).not.toHaveBeenCalled();
      const first = (await queuedJobs(t.app, RUN_PLAN)).find(
        (j) => (j.payload as { askId: string }).askId === ask.id,
      );
      expect(first).toBeTruthy();
      // An early delivery requeues the very job currently held by the worker, without losing it.
      await t.app.orm.em
        .fork()
        .execute('update buffcore_jobs set run_at = now() where id = ?', [first?.id]);
      await drainJobs(t.app);
      const again = (await queuedJobs(t.app, RUN_PLAN)).filter(
        (j) => (j.payload as { askId: string }).askId === ask.id,
      );
      expect(again).toHaveLength(1);
      expect(again[0]?.id).not.toBe(first?.id);
      if (lost)
        await t.app.orm.em.fork().nativeUpdate(Operator, { userId: support.id }, { roles: [] });
      const now = vi.spyOn(Date, 'now').mockReturnValue(at + 1);
      try {
        await t.app.orm.em
          .fork()
          .execute('update buffcore_jobs set run_at = now() where id = ?', [again[0]?.id]);
        await drainJobs(t.app);
        expect((await read(ask.id)).steps[0]?.state).toBe(lost ? 'refused' : 'done');
        expect(sent).toHaveBeenCalledTimes(lost ? 0 : 1);
      } finally {
        now.mockRestore();
        await t.app.orm.em
          .fork()
          .nativeUpdate(Operator, { userId: support.id }, { roles: ['support'] });
      }
    },
  );

  it('checks part rights again before each step', async () => {
    const em = t.app.orm.em.fork();
    const accountId = uuidv7();
    em.create(Account, { id: accountId, displayId: uuidv7(), kind: 'business' });
    em.create(AccountMember, { accountId, userId: owner.id, role: 'owner' });
    em.create(AccountMember, {
      accountId,
      userId: support.id,
      role: '',
      rights: [{ gives: 'library.scoped', part: { type: 'account', id: accountId } }],
    });
    await em.flush();
    const scoped = { ...step('library.scoped'), input: { ...step().input, params: { accountId } } };
    const ask = await approved([scoped, scoped]);
    sent.mockImplementationOnce(async (_body, ctx) => {
      await ctx.em.nativeUpdate(AccountMember, { accountId, userId: support.id }, { rights: [] });
      return { ok: true };
    });
    await drainJobs(t.app);
    expect((await read(ask.id)).steps.map((s) => s.state)).toEqual(['done', 'refused']);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it.each(['class', 'allowOut'])(
    'rechecks changed data policy before running: %s',
    async (change) => {
      const ask = await approved([step('library.content_send')]);
      const config = aiConfig(t.app);
      const cls = config.classes.assistant;
      const product = t.app.product;
      if (change === 'class' && cls) config.classes.assistant = { ...cls, receives: [] };
      else t.app.product = { ...product, connect: { allowOut: [] } };
      try {
        await drainJobs(t.app);
        expect((await read(ask.id)).steps[0]).toMatchObject({
          state: 'refused',
          reason: 'carries',
        });
      } finally {
        if (cls) config.classes.assistant = cls;
        t.app.product = product;
      }
    },
  );

  it('a failed completion observer logs and leaves the plan waiting without failing the audit', async () => {
    const ask = await approved([step('library.human')]);
    await drainJobs(t.app);
    const itemId = (await read(ask.id)).steps[0]?.waiting?.itemId ?? '';
    const warn = vi.fn();
    const original = t.app.ctx({ actor: support });
    const broken = {
      ...original,
      log: { ...original.log, warn },
      approval: { itemId, action: 'library.human', approvedBy: owner.id },
      app: {
        ...t.app,
        orm: {
          em: {
            fork: () => {
              throw new Error('PRIVATE DB ERROR');
            },
          },
        },
      },
    } as unknown as Ctx;
    await expect(
      completeWaitingStep(broken, {
        action: 'library.human',
        result: 'ok',
        detail: { approval: itemId },
      }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('PRIVATE DB ERROR');
    expect((await read(ask.id)).stage).toBe('waiting');
  });

  it('records the step outcome after a failure', async () => {
    const ask = await approved([step('library.fail'), step()]);
    await drainJobs(t.app);
    const lines = await t.app.orm.em
      .fork()
      .execute<{ result: string; detail: { state: string } }[]>(
        'select result, detail from audit_log where action = ? and object_id = ?',
        ['assistant.plan_step', ask.id],
      );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ result: 'error', detail: { state: 'failed' } });
  });

  it('exports the asker’s own plan facts with approval time and ID, never inputs', async () => {
    const ask = await approved([step()]);
    const exportFor = (actor = support) =>
      onExportAccount.call(t.app, t.app.ctx({ actor }), {
        accountId: uuidv7(),
        userIds: [support.id],
        subjects: {},
      });
    const data = await exportFor();
    const rows = data.find((p) => p.json?.['assistant/asks.json'])?.json?.[
      'assistant/asks.json'
    ] as { id: string; plan?: unknown }[];
    expect(rows.find((r) => r.id === ask.id)?.plan).toEqual({
      approvals: [{ id: ask.plan?.approvalId, at: ask.plan?.approval?.signatures[0]?.at }],
      steps: [{ actionKey: 'library.plan_send', state: 'not-run' }],
    });
    expect(JSON.stringify(data)).not.toMatch(/PRIVATE INPUT|recipients|"input"/);
    expect(JSON.stringify(await exportFor(owner))).not.toContain(ask.id);
    await post(ask.id, 'stop');
    await drainJobs(t.app);
  });

  it('only the asker can stop an approved plan before a queued step', async () => {
    const unapproved = await make();
    expect((await post(unapproved.id, 'stop')).statusCode).toBe(409);
    const ask = await approved();
    for (const actor of [
      { kind: 'member', id: uuidv7() },
      { ...support, via: 'mcp', credentialId: uuidv7() },
      { kind: 'agent', id: 'outside' },
    ] as Actor[])
      expect((await post(ask.id, 'stop', undefined, actor)).statusCode).toBe(403);
    expect((await post(ask.id, 'stop', undefined, owner)).statusCode).toBe(404);
    expect((await post(ask.id, 'stop')).statusCode).toBe(200);
    await drainJobs(t.app);
    expect(await read(ask.id)).toMatchObject({ stage: 'stopped', stoppedBy: { id: support.id } });
    expect((await read(ask.id)).steps.map((s) => s.state)).toEqual(['not-run', 'not-run']);
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'a running step finishes and keeps its outcome after stop: fails=%s',
    async (fails) => {
      const ask = await approved();
      sent.mockImplementationOnce(async () => {
        expect((await post(ask.id, 'stop')).statusCode).toBe(200);
        if (fails) throw new Error('failure');
        return { ok: true };
      });
      await drainJobs(t.app);
      expect((await read(ask.id)).stage).toBe('stopped');
      expect((await read(ask.id)).steps.map((s) => s.state)).toEqual([
        fails ? 'failed' : 'done',
        'not-run',
      ]);
      expect(sent).toHaveBeenCalledTimes(1);
    },
  );

  it('stopping a waiting plan withdraws its held action and cannot continue it', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    const itemId = (await read(ask.id)).steps[0]?.waiting?.itemId ?? '';
    expect((await post(ask.id, 'stop')).statusCode).toBe(200);
    await expect(approve(t.app.ctx({ actor: owner }), itemId)).rejects.toThrow();
    expect((await post(ask.id, 'continue')).statusCode).toBe(409);
    expect((await read(ask.id)).steps.map((s) => s.state)).toEqual(['not-run', 'not-run']);
    expect(sent).not.toHaveBeenCalled();
  });

  it('a retry recovers an interrupted step even when a stop was already requested', async () => {
    const ask = await approved();
    const plan = ask.plan as AssistantPlan;
    plan.stoppedBy = { id: support.id, at: new Date().toISOString() };
    if (plan.steps[0]) plan.steps[0].state = 'running';
    await t.app.orm.em.fork().nativeUpdate(AssistantAskEntity, { id: ask.id }, { askPlan: plan });
    await drainJobs(t.app);
    expect(await read(ask.id)).toMatchObject({
      stage: 'stopped',
      steps: [{ state: 'failed', failure: 'interrupted' }, { state: 'not-run' }],
    });
    expect(sent).not.toHaveBeenCalled();
  });

  it('keeps an approval action already running when its waiting plan is stopped', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    sent.mockImplementationOnce(async () => {
      expect((await post(ask.id, 'stop')).statusCode).toBe(200);
      return { ok: true };
    });
    await approve(
      t.app.ctx({ actor: owner }),
      (await read(ask.id)).steps[0]?.waiting?.itemId ?? '',
    );
    expect((await read(ask.id)).stage).toBe('stopped');
    expect((await read(ask.id)).steps.map((s) => s.state)).toEqual(['done', 'not-run']);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('a late waiting outcome cannot undo Go on after Approvals finished the action', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    const waiting = (await read(ask.id)).steps[0];
    if (!waiting?.waiting) throw new Error('Missing waiting step');
    await approve(t.app.ctx({ actor: owner }), waiting.waiting.itemId);
    expect((await post(ask.id, 'continue')).statusCode).toBe(200);
    await settle(t.app.ctx({ actor: support }), ask.id, waiting);
    expect((await read(ask.id)).steps[0]?.state).toBe('done');
    await drainJobs(t.app);
    expect((await read(ask.id)).stage).toBe('done');
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed approved run tracked until Stop withdraws its reopened item', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    const itemId = (await read(ask.id)).steps[0]?.waiting?.itemId ?? '';
    sent.mockImplementationOnce(async () => {
      expect((await post(ask.id, 'stop')).statusCode).toBe(200);
      throw new Error('The approved attempt failed');
    });
    await expect(approve(t.app.ctx({ actor: owner }), itemId)).rejects.toThrow(
      'The approved attempt failed',
    );
    expect((await approvalItem(t.app.ctx({ actor: owner }), itemId)).status).toBe('open');
    expect(await read(ask.id)).toMatchObject({
      stage: 'waiting',
      stoppedBy: { id: support.id },
      steps: [{ state: 'waiting', decided: false }, { state: 'not-run' }],
    });
    const audit = await t.app.orm.em
      .fork()
      .execute<{ result: string }[]>(
        'select result from audit_log where action = ? and object_id = ? order by at desc limit 1',
        ['assistant.plan_step', ask.id],
      );
    expect(audit[0]?.result).toBe('error');
    expect((await post(ask.id, 'stop')).statusCode).toBe(200);
    await expect(approve(t.app.ctx({ actor: owner }), itemId)).rejects.toThrow();
    expect(await read(ask.id)).toMatchObject({
      stage: 'stopped',
      steps: [{ state: 'not-run' }, { state: 'not-run' }],
    });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('lists a withdrawn action as a decided rejection in Approvals', async () => {
    const ask = await approved([step('library.human')]);
    await drainJobs(t.app);
    const itemId = (await read(ask.id)).steps[0]?.waiting?.itemId ?? '';
    expect((await post(ask.id, 'stop')).statusCode).toBe(200);
    const response = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/automation/drafts?status=resolved',
      headers: actAs(owner),
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().items).toContainEqual(
      expect.objectContaining({
        id: itemId,
        status: 'resolved',
        resolution: 'rejected',
        resolvedBy: support.id,
        resolvedAt: expect.any(String),
      }),
    );
    const waiting = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/automation/drafts?status=open',
      headers: actAs(owner),
    });
    expect(waiting.json().items.some((item: { id: string }) => item.id === itemId)).toBe(false);
  });
});
