import { approvalSchema } from '@buffcore/contracts/approvals';
import type { AssistantAsk, AssistantPlan } from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import type { Actor, Ctx } from '@buffcore/server';
import { actAs, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiCall } from '../ai/index.ts';
import { closeAuth, Operator } from '../identity/index.ts';
import { closeItem } from '../inbox/index.ts';
import { approve, reject, saveRules } from '../rules/index.ts';
import { AssistantAskEntity } from './entity.ts';
import migration from './migrations/0002-plans.ts';
import { fingerprint, RUN_PLAN } from './plan-record.ts';
import { planJob } from './run-plan.ts';
import { assistantApp, owner, support } from './test/app.ts';
import { planActions, sent } from './test/plan-actions.ts';

const step = (actionKey = 'library.plan_send', text = 'Hello') => ({
  actionKey,
  input: { body: { text, recipients: ['one', 'one', 'two'] } },
  summary: 'MODEL CLAIMS 999 PEOPLE',
  when: { kind: 'now' as const },
});

describe('one exact plan, approved by its asker', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: support });
  const post = (id: string, path: string, payload?: unknown, actor: Actor = support) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/admin/assistant/asks/${id}/${path}`,
      headers: actAs(actor),
      ...(payload ? { payload } : {}),
    });
  const read = async (id: string) =>
    (
      await t.server.inject({
        method: 'GET',
        url: `/v1/admin/assistant/asks/${id}`,
        headers: actAs(support),
      })
    ).json<AssistantAsk>();
  const planOf = async (id: string) => (await read(id)).plan as AssistantPlan;
  async function make(steps = [step(), step('library.plan_send', 'Second')]) {
    const em = t.app.orm.em.fork();
    const row = em.create(AssistantAskEntity, {
      operatorId: support.id,
      askText: 'Make a plan',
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
  async function approved(steps?: ReturnType<typeof step>[]) {
    const ask = await make(steps);
    const response = await post(ask.id, 'approve');
    expect(response.statusCode, response.body).toBe(200);
    return response.json<AssistantAsk>();
  }
  beforeAll(async () => {
    t = await assistantApp([], true, [], planActions);
  });
  beforeEach(() => {
    sent.mockClear();
  });
  afterAll(async () => {
    if (t) {
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('runs in order as the approver, with one plan audit per step; a retry repeats nothing', async () => {
    const ask = await approved();
    const plan = ask.plan as AssistantPlan;
    expect(approvalSchema.parse(plan.approval)).toMatchObject({
      kind: 'plan',
      signatures: [
        {
          by: support.id,
          fingerprint: fingerprint(plan),
          commit: expect.stringMatching(/^[0-9a-f]{40}$/),
        },
      ],
    });
    await drainJobs(t.app);
    expect((await planOf(ask.id)).stage).toBe('done');
    expect(sent.mock.calls.map(([body]) => (body as { text: string }).text)).toEqual([
      'Hello',
      'Second',
    ]);
    for (const [, call] of sent.mock.calls)
      expect(call.actor).toMatchObject({ kind: 'operator', id: support.id, roles: ['support'] });
    expect(sent.mock.calls[0]?.[1].job?.key).toBe(`${plan.approvalId}:${plan.steps[0]?.id}`);
    const audit = await t.app.orm.em
      .fork()
      .execute<{ actor_id: string; detail: unknown }[]>(
        'select actor_id, detail from audit_log where action = ? and object_id = ? order by at',
        ['assistant.plan_step', ask.id],
      );
    expect(audit).toHaveLength(2);
    for (const [i, line] of audit.entries())
      expect(line).toMatchObject({
        actor_id: support.id,
        detail: { step: plan.steps[i]?.id, approval: plan.approvalId, operator: support.id },
      });
    await planJob.run({ askId: ask.id }, ctx());
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it.each(['input', 'action', 'time', 'order'] as const)(
    'refuses an artifact changed after approval: %s',
    async (change) => {
      const ask = await approved();
      const plan = ask.plan as AssistantPlan;
      const first = plan.steps[0];
      if (!first) throw new Error('missing step');
      if (change === 'input') first.input = { body: { text: 'Changed' } };
      if (change === 'action') first.actionKey = 'library.send';
      if (change === 'time') first.when = { kind: 'at', at: '2026-12-01T00:00:00.000Z' };
      if (change === 'order') plan.steps.reverse();
      await t.app.orm.em.fork().nativeUpdate(AssistantAskEntity, { id: ask.id }, { askPlan: plan });
      await drainJobs(t.app);
      expect(await planOf(ask.id)).toMatchObject({
        stage: 'stopped',
        steps: [{ state: 'failed', failure: 'fingerprint' }, { state: 'not-run' }],
      });
      expect(sent).not.toHaveBeenCalled();
    },
  );

  it('stops at a failure, preserves earlier success, never runs the remainder or leaks error text', async () => {
    const ask = await approved([step(), step('library.fail'), step()]);
    await drainJobs(t.app);
    const plan = await planOf(ask.id);
    expect(plan.steps.map((s) => s.state)).toEqual(['done', 'failed', 'not-run']);
    expect(plan.stage).toBe('stopped');
    expect(plan.steps[1]?.failure).toBe('action_failed');
    expect(JSON.stringify(plan)).not.toContain('PRIVATE_FAILURE');
    await planJob.run({ askId: ask.id }, ctx());
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('refuses lost operator reach before a run', async () => {
    const ask = await approved();
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Operator, { userId: support.id }, { roles: [] });
    try {
      await drainJobs(t.app);
      expect(await planOf(ask.id)).toMatchObject({
        stage: 'stopped',
        steps: [{ state: 'refused' }, { state: 'not-run' }],
      });
      expect(sent).not.toHaveBeenCalled();
    } finally {
      await em.nativeUpdate(Operator, { userId: support.id }, { roles: ['support'] });
    }
  });

  it('rebuilds the operator between steps rather than keeping reach from the first', async () => {
    const ask = await approved();
    sent.mockImplementationOnce(async (_body: unknown, call: Ctx) => {
      await call.em.nativeUpdate(Operator, { userId: support.id }, { roles: [] });
      return { ok: true };
    });
    try {
      await drainJobs(t.app);
      expect((await planOf(ask.id)).steps.map((s) => s.state)).toEqual(['done', 'refused']);
      expect(sent).toHaveBeenCalledTimes(1);
    } finally {
      await t.app.orm.em
        .fork()
        .nativeUpdate(Operator, { userId: support.id }, { roles: ['support'] });
    }
  });

  it('will not replay an interrupted external attempt', async () => {
    const ask = await approved();
    const plan = ask.plan as AssistantPlan;
    if (plan.steps[0]) plan.steps[0].state = 'running';
    await t.app.orm.em.fork().nativeUpdate(AssistantAskEntity, { id: ask.id }, { askPlan: plan });
    await drainJobs(t.app);
    expect(await planOf(ask.id)).toMatchObject({
      stage: 'stopped',
      steps: [{ state: 'failed', failure: 'interrupted' }, { state: 'not-run' }],
    });
    expect(sent).not.toHaveBeenCalled();
  });

  it.each(['library.human', 'library.held'])(
    'waits in Approvals and continues only after the action runs: %s',
    async (key) => {
      if (key === 'library.held')
        await saveRules(t.app.ctx({ actor: owner }), key, [{ who: ['people'], do: 'approve' }]);
      const ask = await approved([step(key), step()]);
      await drainJobs(t.app);
      const plan = await planOf(ask.id);
      expect(plan).toMatchObject({
        stage: 'waiting',
        steps: [{ state: 'waiting' }, { state: 'not-run' }],
      });
      expect(sent).not.toHaveBeenCalled();
      expect((await post(ask.id, 'continue')).statusCode).toBe(409);
      expect((await post(ask.id, 'continue', undefined, owner)).statusCode).toBe(404);
      const itemId = plan.steps[0]?.waiting?.itemId ?? '';
      await approve(t.app.ctx({ actor: owner }), itemId);
      expect(sent).toHaveBeenCalledTimes(1);
      expect((await post(ask.id, 'continue')).statusCode).toBe(200);
      expect((await post(ask.id, 'continue')).statusCode).toBe(409);
      await drainJobs(t.app);
      expect((await planOf(ask.id)).stage).toBe('done');
      expect(sent).toHaveBeenCalledTimes(2);
      await planJob.run({ askId: ask.id }, ctx());
      expect(sent).toHaveBeenCalledTimes(2);
    },
  );

  it('a rejected always-human action stops the remainder', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    await reject(
      t.app.ctx({ actor: owner }),
      (await planOf(ask.id)).steps[0]?.waiting?.itemId ?? '',
    );
    expect((await post(ask.id, 'continue')).statusCode).toBe(200);
    expect((await planOf(ask.id)).stage).toBe('stopped');
    await drainJobs(t.app);
    expect(sent).not.toHaveBeenCalled();
  });

  it('does not advance while a resolved approval has not finished its action', async () => {
    const ask = await approved([step('library.human'), step()]);
    await drainJobs(t.app);
    const itemId = (await planOf(ask.id)).steps[0]?.waiting?.itemId ?? '';
    await closeItem(t.app.ctx({ actor: owner }), itemId, { resolution: 'approved' });
    expect((await post(ask.id, 'continue')).statusCode).toBe(409);
    expect((await planOf(ask.id)).stage).toBe('waiting');
    expect(sent).not.toHaveBeenCalled();
  });

  it('serializes duplicate jobs and leaves the original queued replay harmless', async () => {
    const ask = await approved();
    await Promise.all([
      planJob.run({ askId: ask.id }, ctx()),
      planJob.run({ askId: ask.id }, ctx()),
    ]);
    expect((await planOf(ask.id)).stage).toBe('done');
    expect(sent).toHaveBeenCalledTimes(2);
    await drainJobs(t.app);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('never runs an unapproved plan', async () => {
    const ask = await make();
    await planJob.run({ askId: ask.id }, ctx());
    expect((await planOf(ask.id)).stage).toBe('planned');
    expect(sent).not.toHaveBeenCalled();
  });

  it('another operator cannot read, make, edit, remove, approve, discard or continue a plan', async () => {
    const ask = await make();
    const stepId = ask.plan?.steps[0]?.id;
    const response = await t.server.inject({
      method: 'GET',
      url: `/v1/admin/assistant/asks/${ask.id}`,
      headers: actAs(owner),
    });
    expect(response.statusCode).toBe(404);
    for (const path of [
      'plan',
      `steps/${stepId}`,
      `steps/${stepId}/remove`,
      'approve',
      'discard',
      'continue',
    ]) {
      expect(
        (
          await post(
            ask.id,
            path,
            path === `steps/${stepId}` ? { input: {}, when: { kind: 'now' } } : undefined,
            owner,
          )
        ).statusCode,
      ).toBe(404);
    }
    for (const actor of [
      { kind: 'member', id: uuidv7() },
      { ...support, via: 'mcp', credentialId: uuidv7() },
      { kind: 'agent', id: 'outside' },
      { ...support, needsTwoFactor: true },
    ] as Actor[])
      expect((await post(ask.id, 'approve', undefined, actor)).statusCode).toBe(403);
  });

  it('refused steps block approval; fixing input or removing them checks again', async () => {
    const ask = await make([
      step('library.owner_send'),
      { ...step(), input: { body: { text: '' } } } as ReturnType<typeof step>,
    ]);
    const [unreachable, invalid] = ask.plan?.steps ?? [];
    expect(invalid?.refusal?.field).toBe('body.text');
    expect((await post(ask.id, 'approve')).statusCode).toBe(409);
    expect((await post(ask.id, `steps/${unreachable?.id}/remove`)).statusCode).toBe(200);
    expect(
      (
        await post(ask.id, `steps/${invalid?.id}`, {
          input: { body: { text: 'Fixed' } },
          when: { kind: 'now' },
        })
      ).statusCode,
    ).toBe(200);
    expect((await planOf(ask.id)).steps[0]).toMatchObject({
      state: 'proposed' as const,
      reason: null,
    });
    expect((await planOf(ask.id)).steps[0]?.refusal).toBeUndefined();
    expect((await post(ask.id, 'approve')).statusCode).toBe(200);
    for (const path of ['plan', 'discard', `steps/${invalid?.id}/remove`])
      expect((await post(ask.id, path)).statusCode).toBe(409);
    expect(
      (await post(ask.id, `steps/${invalid?.id}`, { input: step().input, when: { kind: 'now' } }))
        .statusCode,
    ).toBe(409);
    await drainJobs(t.app);
  });

  it('neither a kind outside the class nor one kept in by the product can run', async () => {
    const ask = await make([step('library.health_send'), step('library.content_send')]);
    expect(ask.plan?.steps.map((s) => s.reason)).toEqual(['carries', 'carries']);
    expect((await post(ask.id, 'approve')).statusCode).toBe(409);
    expect(sent).not.toHaveBeenCalled();
  });

  it('uses recipients and declared send cost; unknown stays unknown and AI cost comes from the call', async () => {
    const ask = await make();
    expect(ask.plan?.steps[0]).toMatchObject({ recipients: ['one', 'two'], sendMicro: 120 });
    expect(ask.plan?.aiMicro).toBeNull();
    const em = t.app.orm.em.fork();
    const call = em.create(AiCall, {
      input: null,
      output: null,
      at: new Date(),
      purpose: 'assistant.ask',
      refs: { ask: ask.id },
      profileVersion: 1,
      runtime: 'direct',
      provider: 'anthropic',
      model: 'fixture',
      status: 'ok',
      fallbackUsed: false,
      locale: 'en',
      tokensIn: 1,
      tokensOut: 1,
      costMicroUsd: 4321,
      latencyMs: 1,
    });
    await em.flush();
    await em.nativeUpdate(AssistantAskEntity, { id: ask.id }, { callId: call.id });
    await post(ask.id, 'discard');
    expect((await post(ask.id, 'plan')).json<AssistantAsk>().plan?.aiMicro).toBe(4321);
    const unknown = await make([step('library.send')]);
    expect(unknown.plan?.steps[0]?.sendMicro).toBeNull();
  });

  it('a set time queues a delayed job and does not send early', async () => {
    const ask = await make([step()]);
    const at = new Date(Date.now() + 120000).toISOString();
    await post(ask.id, `steps/${ask.plan?.steps[0]?.id}`, {
      input: step().input,
      when: { kind: 'at', at },
    });
    await post(ask.id, 'approve');
    await drainJobs(t.app);
    expect(sent).not.toHaveBeenCalled();
    const delayed = (await queuedJobs(t.app, RUN_PLAN)).find(
      (j) => (j.payload as { askId: string }).askId === ask.id,
    );
    expect(delayed?.runAt.getTime()).toBeGreaterThanOrEqual(Date.parse(at) - 100);
    expect((await planOf(ask.id)).steps[0]?.state).toBe('not-run');
  });

  it('round-trips assistant/0002-plans with existing ask data intact', async () => {
    const ask = await make();
    const em = t.app.orm.em.fork();
    await em.execute(migration.down);
    await em.execute(migration.up);
    expect(await em.execute('select plan from assistant_asks where id = ?', [ask.id])).toEqual([
      { plan: null },
    ]);
    expect((await read(ask.id)).question).toBe('Make a plan');
    expect((await post(ask.id, 'plan')).statusCode).toBe(200);
  });
});
