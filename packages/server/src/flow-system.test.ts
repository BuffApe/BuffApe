import { ok, route, zId } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { callerAccountId, RIGHTS_CHECK, type RightsCheck } from './access.ts';
import type { ActionInput } from './action-input.ts';
import { RULE_STEP, type RuleStep } from './actions.ts';
import type { App } from './app.ts';
import { can, runAction } from './doors.ts';
import { requireSystemFlowAccount, systemFlowAccount } from './flow-context.ts';
import type { FlowRun } from './flow-run.ts';
import { runAsFlowSystem } from './flow-system.ts';
import { enqueue } from './jobs.ts';
import { type OutgoingMail, sendMail } from './mail.ts';
import { type AuditEntry, type Ctx, defineExtension, defineModule, handle } from './module.ts';
import { createTestApp, drainJobs, type TestApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const accountId = uuidv7();
const otherAccount = uuidv7();
const boardId = uuidv7();
const mailGrant = 'server.send_mail';
const notifyGrant = 'notifications.notify';
const sendKey = 'mailer.send_receipt';
const partKey = 'mailer.send_board_receipt';
const forwardKey = 'mailer.forward_receipt';
const readKey = 'mailer.read_recipient';
const jobName = 'runner.work';

const send = route({
  method: 'POST',
  path: '/v1/ext/mailer/receipt',
  name: 'send_receipt',
  flow: true,
  action: { risk: 'low' },
  carries: [],
  query: z.object({ accountId: zId.optional() }),
  body: z.object({
    recipient: z.object({ accountId: zId }).optional(),
    mailAccount: zId.optional(),
  }),
  response: ok,
  description: 'Send a fixed test receipt for the current account.',
});
const part = route({
  ...send,
  path: '/v1/ext/mailer/boards/:boardId/receipt',
  name: 'send_board_receipt',
  params: z.object({ boardId: zId }),
  part: { type: 'board', param: 'boardId' },
});
const forward = route({ ...send, path: '/v1/ext/mailer/forward', name: 'forward_receipt' });
const read = route({
  method: 'GET',
  path: '/v1/ext/mailer/recipient',
  name: 'read_recipient',
  flow: true,
  carries: ['contact'],
  response: z.object({ email: z.email() }),
  description: 'Read the receipt recipient address for the current account.',
});
const request = route({
  method: 'POST',
  path: '/v1/ext/runner/queue',
  name: 'queue',
  access: 'public',
  response: ok,
});

const run: FlowRun = {
  accountId,
  flow: { id: 'receipt', name: 'Receipt', runId: 'run', activationId: 'v1' },
  stepId: 'deliver',
  allowed: [sendKey, mailGrant],
};
const input = { body: {} };
const mail = { to: 'reader@example.test', subject: 'Receipt', text: 'Paid', html: '<p>Paid</p>' };
const success = { ok: true } as const;
const forbidden = { code: 'forbidden' };
const refused = { stopped: 'refused' };
const provider = vi.fn(async (_app: App, _mail: OutgoingMail): Promise<string | null> => null);
const audit = vi.fn(async (_ctx: Ctx, _entry: AuditEntry) => {});
const rule = vi.fn<RuleStep>(async () => null);
const check = vi.fn(async (_request: unknown, _ctx: Ctx) => {});
const forwardReceipt = vi.fn<(ctx: Ctx) => Promise<unknown>>();
const work = vi.fn<(ctx: Ctx) => Promise<void>>();
const right = vi.fn<RightsCheck>(async (ctx, key, subject) => {
  const account = systemFlowAccount(ctx, key);
  return subject.type === 'account'
    ? account === subject.id
    : account === accountId && subject.id === boardId;
});

const deliver = vi.fn(async (ctx: Ctx, mailAccount?: string) => {
  await sendMail(ctx.app, { ...mail, account: mailAccount ?? callerAccountId(ctx) });
  return success;
});
const mailer = defineExtension({
  key: 'mailer',
  description: 'Sends receipts and reads the current recipient.',
  reads: ['contact'],
  offers: [sendKey, partKey, forwardKey, readKey],
  routes: [
    handle(send, ({ body }, ctx) => deliver(ctx, body.mailAccount), { check }),
    handle(part, ({ body }, ctx) => deliver(ctx, body.mailAccount)),
    handle(forward, async (_, ctx) => {
      await forwardReceipt(ctx);
      return success;
    }),
    handle(read, async () => ({ email: mail.to })),
  ],
});
const runner = defineExtension({
  key: 'runner',
  description: 'Runs receipt work on the worker.',
  uses: [sendKey, readKey],
  jobs: [{ name: jobName, run: async (_, ctx) => work(ctx) }],
  routes: [
    handle(request, async (_, ctx) => {
      const claimed: Ctx = { ...ctx, actor: { kind: 'system', id: ctx.app.name } };
      await enqueue(claimed, jobName);
      return success;
    }),
  ],
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({
    modules: [
      mailer,
      runner,
      defineModule({
        key: 'identity',
        description: 'Answers whether a step may write on the requested subject.',
        contributes: [{ to: RIGHTS_CHECK, answer: right }],
      }),
      defineModule({
        key: 'rules',
        description: 'Answers the action rule and handles test mail and audit.',
        contributes: [{ to: RULE_STEP, answer: rule }],
        hooks: { 'server.sendMail': provider, 'server.audit': audit },
      }),
    ],
    product: {
      extensions: {
        mailer: { package: '@test/mailer', reads: ['contact'], hosts: [] },
        runner: { package: '@test/runner', reads: [], hosts: [] },
      },
    },
  });
});
afterAll(async () => t?.close());
beforeEach(() => {
  vi.clearAllMocks();
  check.mockReset();
  forwardReceipt.mockReset();
  work.mockReset();
  t.app.outbox.length = 0;
});

const step = (key: string, allowed: string[], data: ActionInput = input, ctx = t.app.ctx()) =>
  runAsFlowSystem(ctx, { ...run, allowed }, key, data);

it('dispatches with the product actor and account, and audits the same flow', async () => {
  expect(await runAsFlowSystem(t.app.ctx(), run, sendKey, input)).toEqual(success);
  const actor = { kind: 'system', id: t.app.name, accountId };
  const context = expect.objectContaining({
    actor,
    flow: expect.objectContaining({ runId: 'run' }),
  });
  expect(check).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(input), context);
  expect(right).toHaveBeenCalledExactlyOnceWith(
    context,
    sendKey,
    { type: 'account', id: accountId },
    undefined,
  );
  expect(t.app.outbox).toEqual([{ ...mail, account: accountId }]);
  expect(audit).toHaveBeenCalledExactlyOnceWith(
    context,
    expect.objectContaining({ action: sendKey, result: 'ok' }),
  );
});

it('validates the account and the originating server context before dispatch', async () => {
  const ctx = t.app.ctx();
  await expect(
    runAsFlowSystem(ctx, { ...run, accountId: 'invalid' }, sendKey, input),
  ).rejects.toMatchObject({ code: 'bad_request' });
  await expect(
    runAsFlowSystem({ ...ctx, pathAccountId: otherAccount }, run, sendKey, input),
  ).rejects.toMatchObject(forbidden);
  await expect(
    runAsFlowSystem(t.app.ctx({ actor: null }), run, sendKey, input),
  ).rejects.toMatchObject(forbidden);
  expect(deliver).not.toHaveBeenCalled();
});

it('checks the declared account in route input and on the resolved part', async () => {
  expect(
    await step(sendKey, [sendKey, mailGrant], { ...input, query: { accountId: otherAccount } }),
  ).toEqual(refused);
  expect(
    await step(sendKey, [sendKey, mailGrant], { body: { recipient: { accountId: otherAccount } } }),
  ).toEqual(refused);
  expect(
    await step(partKey, [partKey, mailGrant], { ...input, params: { boardId: uuidv7() } }),
  ).toEqual(refused);
  expect(deliver).not.toHaveBeenCalled();
  expect(await step(partKey, [partKey, mailGrant], { ...input, params: { boardId } })).toEqual(
    success,
  );
  expect(t.app.outbox).toEqual([{ ...mail, account: accountId }]);
});

it('rejects mail without its own action grant or matching account before reaching the provider', async () => {
  expect(await step(sendKey, [sendKey])).toEqual(refused);
  expect(
    await step(sendKey, [sendKey, mailGrant], { body: { mailAccount: otherAccount } }),
  ).toEqual(refused);
  expect(provider).not.toHaveBeenCalled();
  expect(t.app.outbox).toEqual([]);
});

it('gives notification callers the account only through a live, declared service grant', async () => {
  const outside = t.app.ctx();
  let saved: Ctx | undefined;
  forwardReceipt.mockImplementation(async (ctx) => {
    saved = ctx.app.ctx();
    expect(requireSystemFlowAccount(ctx.app, notifyGrant, saved)).toBe(accountId);
    expect(() => requireSystemFlowAccount(ctx.app, notifyGrant, outside)).toThrow('forbidden');
    expect(() => requireSystemFlowAccount(ctx.app, mailGrant, saved)).toThrow('forbidden');
    expect(await can(ctx, sendKey)).toBe(false);
    await expect(runAction(outside, send, input)).rejects.toMatchObject(forbidden);
    await expect(runAsFlowSystem(saved, run, sendKey, input)).rejects.toMatchObject(forbidden);
  });
  expect(await step(forwardKey, [forwardKey, notifyGrant])).toEqual(success);
  expect(saved).toBeDefined();
  expect(() => requireSystemFlowAccount(t.app, notifyGrant, saved)).toThrow('forbidden');
  expect(deliver).not.toHaveBeenCalled();
});

it('requires worker provenance and preserves the calling extension’s uses and reads', async () => {
  work.mockImplementationOnce(async (ctx) => {
    await expect(runAsFlowSystem({ ...ctx }, run, sendKey, input)).rejects.toMatchObject(forbidden);
    expect(await step(partKey, [partKey], input, ctx)).toEqual({ stopped: 'action_not_declared' });
    expect(await step(readKey, [readKey], {}, ctx)).toEqual(refused);
    expect(await runAsFlowSystem(ctx, run, sendKey, input)).toEqual(success);
  });
  await enqueue(t.app.ctx(), jobName);
  await drainJobs(t.app);
  expect(work).toHaveBeenCalledTimes(1);

  work.mockImplementationOnce(async (ctx) => {
    expect(ctx.actor).toMatchObject({ kind: 'system' });
    await expect(runAsFlowSystem(ctx, run, sendKey, input)).rejects.toMatchObject(forbidden);
  });
  expect((await t.server.inject({ method: 'POST', url: request.path })).statusCode).toBe(200);
  await drainJobs(t.app);
  expect(work).toHaveBeenCalledTimes(2);
  expect(t.app.outbox).toEqual([{ ...mail, account: accountId }]);
});

it('refuses a nested handler whose route check completes after the step has ended', async () => {
  const checking = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<unknown>();
  check.mockImplementationOnce(() => {
    checking.resolve();
    return release.promise;
  });
  forwardReceipt.mockImplementationOnce(async (ctx) => {
    void runAction(ctx, send, input).then(finished.resolve, finished.resolve);
    await checking.promise;
  });
  try {
    expect(await step(forwardKey, [forwardKey, sendKey, mailGrant])).toEqual(success);
  } finally {
    release.resolve();
  }
  expect(await finished.promise).toMatchObject(forbidden);
  expect(deliver).not.toHaveBeenCalled();
});

it('audits an unexpected handler failure and propagates the original error', async () => {
  const error = new Error('provider failure');
  provider.mockRejectedValueOnce(error);
  await expect(runAsFlowSystem(t.app.ctx(), run, sendKey, input)).rejects.toBe(error);
  expect(audit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ actor: expect.objectContaining({ kind: 'system', accountId }) }),
    { action: sendKey, result: 'error', via: 'flow:receipt' },
  );
  expect(t.app.outbox).toEqual([]);
});
