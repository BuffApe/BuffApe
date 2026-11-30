import { ok, route } from '@buffcore/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RIGHTS_CHECK, type RightsCheck } from './access.ts';
import { RULE_STEP, type RuleStep } from './actions.ts';
import { runAction } from './doors.ts';
import { type FlowMemberRun, runAsFlowMember } from './flow-member.ts';
import { flowMemberCheck } from './flow-member-check.ts';
import { enqueue } from './jobs.ts';
import { type Ctx, defineExtension, defineModule, handle } from './module.ts';
import { createTestApp, drainJobs, type TestApp } from './testing.ts';

const key = 'example.do_work';
const read = route({
  method: 'GET',
  path: '/v1/ext/example/status',
  name: 'read_status',
  response: ok,
  description: 'Read the status of the current account and return whether it is available.',
});
const write = route({
  ...read,
  method: 'POST',
  path: '/v1/ext/example/work',
  name: 'do_work',
  flow: true,
  action: { risk: 'low' },
});
const run: FlowMemberRun = {
  accountId: 'account-id',
  memberId: 'member-id',
  flow: { id: 'flow-id', name: 'Name', runId: 'run-id', activationId: 'activation-id' },
  allowed: [key],
  stepId: 'send-first',
};
const live = vi.fn(async () => true);
const right = vi.fn<RightsCheck>(async () => true);
const rule = vi.fn<RuleStep>(async () => null);
const worked = vi.fn(async (_req: unknown, _ctx: Ctx) => ({ ok: true }) as const);
let execute: (ctx: Ctx) => Promise<unknown>;
const job = async (_payload: unknown, ctx: Ctx) => {
  await execute(ctx);
};
const example = defineExtension({
  key: 'example',
  description: 'Offers one opted-in action.',
  offers: [key, 'example.read_status'],
  jobs: [{ name: 'example.work', run: job }],
  routes: [
    handle(write, worked),
    handle(read, async (_req, ctx) => {
      await runAsFlowMember(ctx, run, key);
      return { ok: true };
    }),
  ],
});
const identity = defineModule({
  key: 'identity',
  description: 'Answers the live membership and rights checks.',
  contributes: [flowMemberCheck.add(live), { to: RIGHTS_CHECK, answer: right }],
});
const rules = defineModule({
  key: 'rules',
  description: 'Answers the rule check.',
  contributes: [{ to: RULE_STEP, answer: rule }],
});
const ordinary = defineModule({
  key: 'ordinary',
  description: 'A job owned by a module instead of an extension.',
  jobs: [{ name: 'ordinary.work', run: job }],
});

describe('delegated action dispatch in the worker', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [example, identity, rules, ordinary],
      product: { extensions: { example: { package: '@test/example', reads: [], hosts: [] } } },
    });
  });
  afterAll(async () => t?.close());
  beforeEach(() => {
    live.mockReset().mockResolvedValue(true);
    right.mockReset().mockResolvedValue(true);
    rule.mockReset().mockResolvedValue(null);
    worked.mockClear();
  });

  async function inJob(invoke: (ctx: Ctx) => Promise<unknown>, name = 'example.work') {
    let answer: unknown;
    execute = async (ctx) => {
      answer = await invoke(ctx);
    };
    await enqueue(t.app.ctx(), name);
    await drainJobs(t.app);
    return answer;
  }

  it('checks declaration, availability, membership, rights and rule in order', async () => {
    const step = (overrides: Partial<FlowMemberRun> = {}, action = key) =>
      inJob((ctx) => runAsFlowMember(ctx, { ...run, ...overrides }, action));
    expect(await step({ allowed: [] }, 'absent.action')).toEqual({
      stopped: 'action_not_declared',
    });
    expect(await step({ allowed: ['absent.action'] }, 'absent.action')).toEqual({
      stopped: 'action_not_offered',
    });
    expect(live).not.toHaveBeenCalled();
    live.mockResolvedValueOnce(false);
    expect(await step()).toEqual({ stopped: 'member_left' });
    expect(right).not.toHaveBeenCalled();
    right.mockResolvedValueOnce(false);
    expect(await step()).toEqual({ stopped: 'right_lost' });
    expect(rule).not.toHaveBeenCalled();
    rule.mockResolvedValueOnce({ waiting: { itemId: 'item', displayId: 'item' } });
    expect(await step()).toEqual({ stopped: 'ask_first' });
    expect(worked).not.toHaveBeenCalled();
    expect(await step()).toEqual({ ok: true });
    expect(worked).toHaveBeenCalledTimes(1);
  });

  it('requires a live invocation of the registered extension job', async () => {
    let original: Ctx | undefined;
    await inJob(async (ctx) => {
      original = ctx;
      await expect(runAsFlowMember({ ...ctx }, run, key)).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(runAction(ctx, read)).rejects.toMatchObject({ code: 'forbidden' });
    });
    if (!original) throw new Error('Expected a worker context');
    await expect(runAsFlowMember(original, run, key)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      inJob((ctx) => runAsFlowMember(ctx, run, key), 'ordinary.work'),
    ).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(worked).not.toHaveBeenCalled();
  });

  it.each([
    ['missing step ID', { ...run, stepId: undefined }],
    ['empty step ID', { ...run, stepId: '' }],
    ['free text in step ID', { ...run, stepId: 'private step name' }],
    ['free text in flow ID', { ...run, flow: { ...run.flow, id: 'private@example.test' } }],
    ['free text in run ID', { ...run, flow: { ...run.flow, runId: 'run\n' } }],
    ['long activation ID', { ...run, flow: { ...run.flow, activationId: 'x'.repeat(100) } }],
  ])('rejects %s before dispatch or audit', async (_field, invalid) => {
    const audit = vi.spyOn(t.app.hooks, 'call');
    try {
      await inJob(async (ctx) => {
        await expect(runAsFlowMember(ctx, invalid as FlowMemberRun, key)).rejects.toMatchObject({
          status: 400,
          message: 'bad_request',
        });
      });
      expect(live).not.toHaveBeenCalled();
      expect(audit.mock.calls.some(([event]) => event === 'server.audit')).toBe(false);
    } finally {
      audit.mockRestore();
    }
  });

  it('binds the owning job to its original extension', async () => {
    const result = await inJob(async (ctx) => {
      ctx.extension = undefined;
      await expect(runAsFlowMember(ctx, run, key)).rejects.toMatchObject({ code: 'forbidden' });
      return true;
    });
    expect(result).toBe(true);
  });

  it('requires the job name to belong to the owning extension', async () => {
    const result = await inJob(async (ctx) => {
      ctx.job = { name: 'ordinary.work', key: 'other-job' };
      await expect(runAsFlowMember(ctx, run, key)).rejects.toMatchObject({ code: 'forbidden' });
      return true;
    });
    expect(result).toBe(true);
  });

  it('rejects a different entity manager even in a transaction', async () => {
    const result = await inJob((ctx) =>
      ctx.em.transactional(async (em) => {
        ctx.em = em;
        await expect(runAsFlowMember(ctx, run, key)).rejects.toMatchObject({ code: 'forbidden' });
        return true;
      }),
    );
    expect(result).toBe(true);
  });

  it('does not keep dispatch authority on a captured handler context', async () => {
    expect(await inJob((ctx) => runAsFlowMember(ctx, run, key))).toEqual({ ok: true });
    const delegated = worked.mock.calls[0]?.[1];
    if (!delegated) throw new Error('Expected a handler context');
    await expect(runAction(delegated, key)).rejects.toMatchObject({ code: 'forbidden' });
    expect(worked).toHaveBeenCalledTimes(1);
  });
});
