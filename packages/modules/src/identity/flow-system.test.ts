import { ok, route, zId } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import {
  AppError,
  type Ctx,
  callerAccountId,
  defineExtension,
  enqueue,
  type FlowRun,
  forbidden,
  handle,
  runAction,
  runAsFlowMember,
  runAsFlowSystem,
  sendMail,
} from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/index.ts';
import events, { Event, emit } from '../events/index.ts';
import { inboxModule } from '../inbox/index.ts';
import { Notification } from '../notifications/entities.ts';
import notifications, { notificationKinds, notify } from '../notifications/index.ts';
import profiles, { seedProfile } from '../profiles/index.ts';
import rules, { defaultRules } from '../rules/index.ts';
import { identityModule } from './manifest.ts';
import { holdsRight } from './rights.ts';
import { onSignup, type Signup } from './signup-points.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { projects } from './test/projects.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const sendKey = 'mailer.send_receipt';
const forwardKey = 'mailer.forward_receipt';
const inspectKey = 'mailer.inspect_rights';
const partKey = 'mailer.send_part_receipt';
const humanKey = 'mailer.review_receipt';
const restartKey = 'mailer.restart_receipt';
const notifyKey = 'mailer.notify_receipt';
const mailGrant = 'server.send_mail';
const notifyGrant = 'notifications.notify';
const notificationKind = 'mailer.receipt';
const sentEvent = 'mailer.receipt_sent';
const startEvent = 'runner.receipt_ready';
const jobName = 'runner.run';
const startPath = '/v1/ext/runner/forward';
const send = route({
  method: 'POST',
  path: '/v1/ext/mailer/receipt',
  name: 'send_receipt',
  body: z.object({
    to: z.email(),
    recipient: z.object({ accountId: zId }).optional(),
    mailAccount: zId.optional(),
  }),
  query: z.object({ accountId: zId.optional() }),
  response: ok,
  flow: true,
  action: { risk: 'low' },
  carries: ['contact'],
  closedBecause: 'Only the product or a signed-in member sends receipts.',
  description: 'Send a receipt for the acting account and record its delivery.',
});
const sendPart = route({
  ...send,
  path: '/v1/ext/mailer/parts/:projectId/receipt',
  params: z.object({ projectId: zId }),
  part: { type: 'project', param: 'projectId' },
  name: 'send_part_receipt',
});
const forward = route({ ...send, path: '/v1/ext/mailer/forward', name: 'forward_receipt' });
const inspect = route({
  ...send,
  path: '/v1/ext/mailer/rights',
  name: 'inspect_rights',
  body: z.object({ other: zId }),
  carries: [],
  response: z.object({
    own: z.boolean(),
    other: z.boolean(),
    extra: z.boolean(),
    detached: z.boolean(),
  }),
});
const human = route({
  ...send,
  path: '/v1/ext/mailer/review',
  name: 'review_receipt',
  action: { risk: 'low', alwaysHuman: true },
});
const restart = route({ ...send, path: '/v1/ext/mailer/restart', name: 'restart_receipt' });
const sendNotice = route({
  ...send,
  path: '/v1/ext/mailer/notify',
  name: 'notify_receipt',
  body: z.object({ members: z.array(zId), profileId: zId.optional() }),
  carries: [],
});
const request = route({
  method: 'POST',
  path: startPath,
  name: 'forward',
  access: 'public',
  body: z.object({
    actor: z.object({ kind: z.literal('system'), id: z.string() }).optional(),
    run: z.unknown(),
    queue: z.boolean(),
  }),
  response: z.unknown(),
  description: 'Test forwarding claims from an HTTP request.',
});

const account = (id: string) => ({ type: 'account', id });
const receipt = (to: string) => ({ body: { to } });
const okResult = { ok: true } as const;

async function deliver(ctx: Ctx, key: string, to: string, mailAccount?: string) {
  const accountId = callerAccountId(ctx);
  if (!accountId || !(await holdsRight(ctx, key, account(accountId)))) throw forbidden();
  await sendMail(ctx.app, {
    account: mailAccount ?? accountId,
    to,
    subject: 'Receipt',
    text: 'Paid',
    html: '<p>Paid</p>',
  });
  await emit(ctx, sentEvent, { subject: account(accountId) });
  return okResult;
}

let signupObserver: ((ctx: Ctx, signup: Signup) => Promise<void>) | undefined;
let checkReceipt: (() => Promise<void>) | undefined;
const sendReceipt = vi.fn(deliver);
const forwardReceipt = (ctx: Ctx, to: string) => runAction(ctx, sendKey, receipt(to));
let forwardStep = forwardReceipt;

const offered = [sendKey, forwardKey, inspectKey, partKey, humanKey, restartKey, notifyKey];
const mailer = defineExtension({
  key: 'mailer',
  description: 'Sends receipts and records delivery history for the test.',
  reads: ['contact'],
  offers: offered,
  events: { [sentEvent]: { subject: 'account' } },
  routes: [
    handle(send, ({ body }, ctx) => sendReceipt(ctx, sendKey, body.to, body.mailAccount), {
      check: async () => checkReceipt?.(),
    }),
    handle(sendPart, ({ body }, ctx) => deliver(ctx, partKey, body.to)),
    handle(human, ({ body }, ctx) => deliver(ctx, humanKey, body.to)),
    handle(forward, async ({ body }, ctx) => {
      await forwardStep(ctx, body.to);
      return okResult;
    }),
    handle(inspect, async ({ body }, ctx) => {
      const target = account(callerAccountId(ctx) ?? '');
      return {
        own: await holdsRight(ctx, inspectKey, target),
        other: await holdsRight(ctx, inspectKey, account(body.other)),
        extra: await holdsRight(ctx, sendKey, target),
        detached: await holdsRight(ctx.app.ctx({ actor: ctx.actor }), inspectKey, target),
      };
    }),
    handle(restart, async ({ body }, ctx) => {
      const fresh = ctx.app.ctx();
      await runAsFlowSystem(fresh, run(undefined, f.otherId), sendKey, receipt(body.to));
      return okResult;
    }),
    handle(sendNotice, async ({ body }, ctx) => {
      await notify(
        ctx.app.ctx(),
        notificationKind,
        body.members.map((id) => ({ kind: 'member', id })),
        {},
        body.profileId ? { profileId: body.profileId } : {},
      );
      return okResult;
    }),
  ],
  contributes: [
    defaultRules.add(...offered.map((action) => ({ action, do: 'run' }) as const)),
    notificationKinds.add({
      [notificationKind]: {
        to: ['member'],
        channels: ['email'],
        email: defineEmail({
          key: 'test.receipt',
          subject: () => 'Receipt',
          Body: () => 'Paid',
        }),
      },
    }),
  ],
});

let t: TestApp;
let f: MemberFixture;
let dispatch: (ctx: Ctx, payload: unknown) => Promise<unknown>;
let outcome: unknown;
const worker = async (payload: unknown, ctx: Ctx) => {
  outcome = await dispatch(ctx, payload);
};
const runner = defineExtension({
  key: 'runner',
  description: 'Dispatches a receipt step outside a request.',
  reads: ['contact'],
  uses: offered,
  contributes: [onSignup.add(async (ctx, signup) => signupObserver?.(ctx, signup))],
  events: { [startEvent]: {} },
  jobs: [
    { name: jobName, run: worker },
    { name: 'runner.on_receipt', on: startEvent, run: worker },
  ],
  routes: [
    handle(request, async ({ body }, ctx) => {
      // Even a handler that relays the claimed actor has no server provenance on this context.
      const forwarded = body.actor ? { ...ctx, actor: body.actor } : ctx;
      if (!body.queue)
        return runAsFlowSystem(forwarded, body.run as FlowRun, sendKey, receipt(f.email()));
      await enqueue(forwarded, jobName, body.run);
      return okResult;
    }),
  ],
});

const run = (keys: string[] = [sendKey, mailGrant], accountId = f.accountId): FlowRun => ({
  accountId,
  flow: { id: 'receipt', name: 'Receipt', runId: uuidv7(), activationId: 'v1' },
  allowed: keys,
  stepId: 'send',
});
const outbox = () => t.app.outbox.filter(({ to }) => to === f.email());
const history = () => t.app.orm.em.fork().find(Event, { name: sentEvent, subjectId: f.accountId });
const audits = (runId: string) =>
  t.app.orm.em
    .fork()
    .execute<
      { actor_kind: string; actor_id: string; detail: Record<string, unknown>; result: string }[]
    >(
      "select actor_kind, actor_id, detail, result from audit_log where detail->>'runId' = ? order by at",
      [runId],
    );

beforeAll(async () => {
  t = await createTestApp({
    modules: [
      identityModule({ accountRoles: { viewer: [sendKey] } }),
      projects,
      events,
      audit,
      inboxModule(),
      notifications,
      profiles,
      rules,
      mailer,
      runner,
    ],
    product: {
      name: 'receipt-test',
      signIn: { leakedPasswords: 'off' },
      extensions: {
        mailer: { package: '@test/mailer', reads: ['contact'], hosts: [] },
        runner: { package: '@test/runner', reads: ['contact'], hosts: [] },
      },
    },
  });
});
afterAll(async () => t?.close());
beforeEach(async () => {
  f = await memberFixture(t);
  outcome = undefined;
  signupObserver = undefined;
  checkReceipt = undefined;
  forwardStep = forwardReceipt;
  sendReceipt.mockClear();
});

it('sends from a product event subscriber and records the product in history and audit', async () => {
  const definition = run();
  dispatch = (ctx) => runAsFlowSystem(ctx, definition, sendKey, receipt(f.email()));
  await emit(t.app.ctx(), startEvent);
  await drainJobs(t.app);
  expect(outcome).toEqual(okResult);
  expect(outbox()).toMatchObject([{ account: f.accountId }]);
  expect(await history()).toMatchObject([
    { actorKind: 'system', actorId: t.app.name, accountId: f.accountId },
  ]);
  expect(await audits(definition.flow.runId)).toEqual([
    {
      actor_kind: 'system',
      actor_id: t.app.name,
      result: 'ok',
      detail: { accountId: f.accountId, runId: definition.flow.runId, activationId: 'v1' },
    },
  ]);
});

it('skips the same send as noAccess when an event carries no authority', async () => {
  const definition = run();
  dispatch = async (ctx) => {
    try {
      return await runAsFlowSystem(ctx, definition, sendKey, receipt(f.email()));
    } catch (error) {
      if (error instanceof AppError && error.code === 'forbidden') return 'noAccess';
      throw error;
    }
  };
  await emit(t.app.ctx({ actor: null }), startEvent);
  await drainJobs(t.app);
  expect(outcome).toBe('noAccess');
  expect(outbox()).toHaveLength(0);
  expect(await history()).toHaveLength(0);
  await emit(t.app.ctx(), startEvent);
  await drainJobs(t.app);
  expect(outcome).toEqual(okResult);
  expect(outbox()).toHaveLength(1);
});

it('keeps public sign-up subscribers and their new contexts from starting a system run', async () => {
  const observed = vi.fn();
  signupObserver = async (ctx, signup) => {
    const definition = run(undefined, signup.accountId);
    const start = (from: Ctx) =>
      runAsFlowSystem(from, definition, sendKey, receipt(f.email())).catch(
        (error: AppError) => error.code,
      );
    observed(
      ctx.requestId,
      ctx.actor,
      ctx.accountId === signup.accountId,
      await start(ctx),
      await start(ctx.app.ctx()),
    );
  };
  const response = await t.server.inject({
    method: 'POST',
    url: '/v1/sign-up',
    headers: { 'x-request-id': 'review-signup-req' },
    payload: { name: 'Test Person', email: f.email(uuidv7()), password: 'a-long-password' },
  });
  expect(response.statusCode).toBe(200);
  expect(observed).toHaveBeenCalledExactlyOnceWith(
    'review-signup-req',
    null,
    true,
    'forbidden',
    'forbidden',
  );
  expect(sendReceipt).not.toHaveBeenCalled();
  expect(outbox()).toHaveLength(0);
});

it('keeps a fresh app context inside a step and refuses a new system run', async () => {
  expect(
    await runAsFlowSystem(t.app.ctx(), run([restartKey]), restartKey, receipt(f.email())),
  ).toEqual({ stopped: 'refused' });
  expect(sendReceipt).not.toHaveBeenCalled();
  expect(outbox()).toHaveLength(0);
});

it('refuses a request context even when it forwards a system actor and its own run input', async () => {
  const definition = run();
  const system = { kind: 'system', id: 'system' } as const;
  for (const input of [
    { headers: actAs(system), payload: { run: definition, queue: false } },
    { headers: actAs(await f.actor()), payload: { actor: system, run: definition, queue: false } },
  ]) {
    const response = await t.server.inject({ method: 'POST', url: startPath, ...input });
    expect(response.statusCode).toBe(403);
  }
  expect(outbox()).toHaveLength(0);
  expect(await audits(definition.flow.runId)).toHaveLength(0);
});

it('does not turn a system claim in request input into authority in a queued job', async () => {
  const definition = run();
  const system = { kind: 'system', id: 'system' } as const;
  dispatch = async (ctx, payload) => ({
    actor: ctx.actor,
    result: await runAsFlowSystem(ctx, payload as FlowRun, sendKey, receipt(f.email())).catch(
      (error: AppError) => error.code,
    ),
  });
  const response = await t.server.inject({
    method: 'POST',
    url: startPath,
    payload: { actor: system, run: definition, queue: true },
  });
  expect(response.statusCode).toBe(200);
  await drainJobs(t.app);
  expect(outcome).toEqual({ actor: system, result: 'forbidden' });
  expect(outbox()).toHaveLength(0);
});

it('bounds system rights to the declared keys and account, including a fresh context in the step', async () => {
  expect(
    await runAsFlowSystem(t.app.ctx(), run([inspectKey]), inspectKey, {
      body: { other: f.otherId },
    }),
  ).toEqual({ own: true, other: false, extra: false, detached: true });
  await expect(
    runAsFlowSystem({ ...t.app.ctx(), accountId: f.otherId }, run(), sendKey, receipt(f.email())),
  ).rejects.toMatchObject({ code: 'forbidden' });
});

it('refuses another account named in the step input or resolved through a part', async () => {
  const ctx = t.app.ctx();
  const input = receipt(f.email());
  expect(
    await runAsFlowSystem(ctx, run(), sendKey, { ...input, query: { accountId: f.otherId } }),
  ).toEqual({ stopped: 'refused' });
  expect(
    await runAsFlowSystem(ctx, run(), sendKey, {
      body: { to: f.email(), recipient: { accountId: f.otherId } },
    }),
  ).toEqual({ stopped: 'refused' });
  const part = (id: string) => ({ ...input, params: { projectId: id } });
  const definition = run([partKey, mailGrant]);
  expect(await runAsFlowSystem(ctx, definition, partKey, part(f.elsewhere.id))).toEqual({
    stopped: 'refused',
  });
  expect(outbox()).toHaveLength(0);
  expect(await runAsFlowSystem(ctx, definition, partKey, part(f.part.id))).toEqual(okResult);
  expect(outbox()).toHaveLength(1);
});

it('refuses undeclared actions in both direct and nested dispatch', async () => {
  const ctx = t.app.ctx();
  expect(await runAsFlowSystem(ctx, run([]), sendKey, receipt(f.email()))).toEqual({
    stopped: 'action_not_declared',
  });
  expect(await runAsFlowSystem(ctx, run([forwardKey]), forwardKey, receipt(f.email()))).toEqual({
    stopped: 'action_not_declared',
  });
  expect(outbox()).toHaveLength(0);
});

it('requires a notification grant and confines member recipients to the flow account', async () => {
  const ctx = t.app.ctx();
  await f.rights(f.guest, 'viewer', []);
  const notice = (keys: string[], members: string[]) =>
    runAsFlowSystem(ctx, run(keys), notifyKey, { body: { members } });
  const rows = () => t.app.orm.em.fork().find(Notification, { recipientId: [f.owner, f.guest] });
  expect(await notice([notifyKey], [f.owner])).toEqual({ stopped: 'refused' });
  expect(await notice([notifyKey, notifyGrant], [f.owner, f.guest])).toEqual({
    stopped: 'refused',
  });
  expect(await rows()).toEqual([]);
  expect(await notice([notifyKey, notifyGrant], [f.owner])).toEqual(okResult);
  expect(await rows()).toMatchObject([{ accountId: f.accountId, recipientId: f.owner }]);
});

it('refuses a notification about a profile in another account', async () => {
  const ctx = t.app.ctx();
  const seed = (accountId: string) =>
    seedProfile(
      ctx.em,
      { accountId, displayName: 'Test Profile', locale: 'en', settings: {} },
      t.app,
    );
  const own = await seed(f.accountId);
  await ctx.em.flush();
  const other = await seed(f.otherId);
  await ctx.em.flush();
  const notice = (profileId: string) =>
    runAsFlowSystem(ctx, run([notifyKey, notifyGrant]), notifyKey, {
      body: { members: [f.owner], profileId },
    });
  expect(await notice(other)).toEqual({ stopped: 'refused' });
  expect(await notice(own)).toEqual(okResult);
  const rows = await t.app.orm.em.fork().find(Notification, { recipientId: f.owner });
  expect(rows).toMatchObject([{ accountId: f.accountId, profileId: own }]);
});

it('requires a mail grant and checks the account sent to the mail service', async () => {
  const ctx = t.app.ctx();
  const to = f.email();
  expect(await runAsFlowSystem(ctx, run([sendKey]), sendKey, receipt(to))).toEqual({
    stopped: 'refused',
  });
  expect(
    await runAsFlowSystem(ctx, run(), sendKey, { body: { to, mailAccount: f.otherId } }),
  ).toEqual({ stopped: 'refused' });
  expect(outbox()).toHaveLength(0);
  expect(await runAsFlowSystem(ctx, run(), sendKey, receipt(to))).toEqual(okResult);
  expect(outbox()).toHaveLength(1);
});

it('refuses a nested send that clears its route check after the parent step returns', async () => {
  const paused = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const nested = Promise.withResolvers<unknown>();
  checkReceipt = () => {
    paused.resolve();
    return release.promise;
  };
  forwardStep = async (ctx, to) => {
    void forwardReceipt(ctx, to).then(nested.resolve, nested.resolve);
    await paused.promise;
  };
  try {
    const definition = run([forwardKey, sendKey, mailGrant]);
    expect(await runAsFlowSystem(t.app.ctx(), definition, forwardKey, receipt(f.email()))).toEqual(
      okResult,
    );
  } finally {
    release.resolve();
  }
  const result = await nested.promise;
  expect(sendReceipt).not.toHaveBeenCalled();
  expect(result).toMatchObject({ code: 'forbidden' });
  expect(outbox()).toHaveLength(0);
});

it('keeps approval rules for the product and live rights and attribution for members', async () => {
  expect(await runAsFlowSystem(t.app.ctx(), run([humanKey]), humanKey, receipt(f.email()))).toEqual(
    { stopped: 'ask_first' },
  );
  const definition = run();
  dispatch = (ctx) =>
    runAsFlowMember(ctx, { ...definition, memberId: f.viewer }, sendKey, receipt(f.email()));
  const memberCtx = await f.ctx(f.viewer);
  await enqueue(memberCtx, jobName);
  await drainJobs(t.app);
  expect(outcome).toEqual(okResult);
  expect(await history()).toMatchObject([{ actorKind: 'member', actorId: f.viewer }]);
  expect(await audits(definition.flow.runId)).toEqual([
    {
      actor_kind: 'member',
      actor_id: f.viewer,
      result: 'ok',
      detail: { runId: definition.flow.runId, activationId: 'v1' },
    },
  ]);
  await f.rights(f.viewer, 'observer', []);
  await enqueue(memberCtx, jobName);
  await drainJobs(t.app);
  expect(outcome).toEqual({ stopped: 'right_lost' });
  expect(outbox()).toHaveLength(1);
});

it('records a stopped step once per account when product flow references coincide', async () => {
  const ctx = t.app.ctx();
  const definition = run([]);
  const other = { ...definition, accountId: f.otherId };
  for (const attempt of [definition, definition, other]) {
    expect(await runAsFlowSystem(ctx, attempt, sendKey, receipt(f.email()))).toEqual({
      stopped: 'action_not_declared',
    });
  }
  expect((await audits(definition.flow.runId)).map(({ detail }) => detail.accountId)).toEqual([
    f.accountId,
    f.otherId,
  ]);
});
