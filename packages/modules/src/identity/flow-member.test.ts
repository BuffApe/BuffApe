import { ok, route, zId } from '@buffcore/contracts';
import type { Rule } from '@buffcore/contracts/rules';
import { uuidv7 } from '@buffcore/db';
import {
  type ActionInput,
  AppError,
  type Ctx,
  defineExtension,
  defineModule,
  enqueue,
  handle,
  runAction,
  runAsFlowMember,
  useAction,
} from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/index.ts';
import { InboxItem, inboxModule } from '../inbox/index.ts';
import rules, { defaultRules, requestApproval } from '../rules/index.ts';
import { AccountMember, User } from './entities.ts';
import { identityModule, leaveAccount, onMembershipChanged } from './index.ts';
import { setAccountDeleted } from './lookups.ts';
import { lockAccount } from './membership-checks.ts';
import { clearPartRights } from './part-offer-checks.ts';
import { removeRole, saveRole, setRights } from './rights-edit.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { projects } from './test/projects.ts';

const readKey = 'example.read_value';
const sendKey = 'example.send_value';
const partKey = 'example.send_part';
const read = route({
  method: 'GET',
  path: '/v1/ext/example/accounts/:accountId',
  params: z.object({ accountId: zId }),
  response: ok,
  name: 'read_value',
  flow: true,
  audit: 'sensitive-read',
  description: 'Read the value for this account and return whether it is available.',
});
const send = route({
  method: 'POST',
  path: '/v1/ext/example/send',
  body: z.object({ text: z.string() }),
  response: ok,
  name: 'send_value',
  flow: true,
  action: { risk: 'high' },
  carries: [],
  description: 'Send a test value from this account and return whether it was accepted.',
});
const sendPart = route({
  ...send,
  path: '/v1/ext/example/parts/:projectId/send',
  params: z.object({ projectId: zId }),
  part: { type: 'project', param: 'projectId' },
  name: 'send_part',
});
const privateRead = route({
  ...read,
  path: '/v1/ext/example/accounts/:accountId/private',
  name: 'read_private',
  carries: ['contact'],
});
const auditReads = ['contactId', 'address', 'id'].flatMap((param) =>
  [false, true].map((sensitive) => {
    const name = `read_${param.toLowerCase()}${sensitive ? '_sensitive' : ''}`;
    return route({
      ...read,
      name,
      path: `/v1/ext/example/${name}/:${param}`,
      params: z.object({ [param]: z.string() }),
      audit: sensitive ? 'sensitive-read' : undefined,
    });
  }),
);
const mutate = (name: string, extra: Partial<typeof send> | { flow: undefined } = {}) =>
  route({ ...send, name, path: `/v1/ext/example/${name}`, ...extra });
const unopted = mutate('unopted', { flow: undefined });
const held = mutate('held');
const refused = mutate('refused');
const human = route({
  ...mutate('human'),
  action: { risk: 'high', alwaysHuman: true },
});
const outer = mutate('outer');
const chained = mutate('chained');
const catchesStop = mutate('catches_stop');
const delayed = mutate('delayed');
const snapshot = mutate('snapshot');
const broken = mutate('broken');
const wrongRole = route({ ...mutate('operator_only'), roles: ['owner'] });
const request = route({
  method: 'POST',
  path: '/v1/ext/runner/request',
  name: 'call_action',
  mcp: true,
  action: { risk: 'low' },
  description: 'Call a test action and return the result to the request caller.',
  body: z.object({ key: z.string(), flow: z.unknown(), input: z.unknown(), delegate: z.boolean() }),
  response: z.unknown(),
});

const sensitive = { body: { text: 'person@example.test token-keep-private' } };
const project = (projectId: string) => ({ ...sensitive, params: { projectId } });
const succeeded = { ok: true } as const;
const memberAction = vi.fn(async (_req: unknown, _ctx: Ctx) => succeeded);
const afterJob = vi.fn(async (_payload: unknown, _ctx: Ctx) => undefined);
const ran = (...calls: Parameters<typeof memberAction>) => memberAction(...calls);
let change: ((ctx: Ctx, accountId: string, id: string | undefined) => Promise<void>) | undefined;
let job: ((payload: unknown, ctx: Ctx) => Promise<void>) | undefined;
const example = defineExtension({
  key: 'example',
  description: 'Offers account actions and a read.',
  reads: ['contact'],
  offers: [
    'read_value',
    'read_private',
    'send_value',
    'send_part',
    'unopted',
    'held',
    'refused',
    'human',
    'outer',
    'chained',
    'catches_stop',
    'delayed',
    'snapshot',
    'broken',
    'operator_only',
    ...auditReads.map(({ name }) => name),
  ].map((name) => `example.${name}`),
  uses: ['bridge.next'],
  routes: [
    handle(read, async (req, ctx) => {
      await ctx.app.hooks.call('server.audit', ctx, {
        action: 'example.read_record',
        objectType: 'record',
        objectId: req.params.accountId,
        result: 'ok',
        detail: { text: sensitive.body.text },
      });
      return ran(req, ctx);
    }),
    handle(privateRead, ran),
    ...auditReads.map((r) => handle(r, ran)),
    ...[send, sendPart, unopted, held, refused, human, wrongRole].map((r) => handle(r, ran)),
    handle(outer, (_req, ctx) => runAction(ctx, send, sensitive) as Promise<typeof succeeded>),
    handle(chained, async (_req, ctx) => {
      await useAction(ctx, 'bridge.next', sensitive);
      return succeeded;
    }),
    handle(catchesStop, async (_req, ctx) => {
      await enqueue(ctx, 'example.after', { recordId: 'test' });
      await runAction(ctx, sendKey, sensitive).catch(() => undefined);
      return succeeded;
    }),
    handle(delayed, async (_req, ctx) => {
      await enqueue(ctx, 'example.after', { recordId: 'test' });
      return succeeded;
    }),
    handle(snapshot, async (_req, ctx) => {
      await requestApproval(ctx, {
        action: sendKey,
        input: { params: {}, query: {}, ...sensitive },
      });
      return succeeded;
    }),
    handle(broken, async () => {
      throw new Error('private error text from person@example.test');
    }),
  ],
  jobs: [{ name: 'example.after', run: afterJob }],
  contributes: [
    defaultRules.add(
      ...[
        'send_value',
        'send_part',
        'unopted',
        'outer',
        'chained',
        'catches_stop',
        'delayed',
        'snapshot',
        'broken',
        'operator_only',
      ].map(
        (name): Rule => ({
          action: `example.${name}`,
          who: ['machines'],
          do: 'run',
        }),
      ),
      { action: 'example.held', who: ['people'], do: 'run' },
      { action: 'example.human', do: 'run' },
      { action: 'example.refused', who: ['machines'], do: 'refuse' },
    ),
  ],
});
const next = route({ ...send, path: '/v1/ext/bridge/next', name: 'next' });
const bridge = defineExtension({
  key: 'bridge',
  description: 'Offers another action for nested dispatch.',
  offers: ['bridge.next'],
  routes: [handle(next, ran)],
  contributes: [defaultRules.add({ action: 'bridge.next', do: 'run' })],
});
const runner = defineExtension({
  key: 'runner',
  description: 'Runs a registered job and remembers changes to its account.',
  uses: [...(example.extension?.offers ?? []), 'missing.action'],
  routes: [
    handle(request, ({ body }, ctx) =>
      body.delegate
        ? runAsFlowMember(ctx, body.flow as Flow, body.key, body.input as ActionInput)
        : runAction(ctx, body.key, body.input as ActionInput),
    ),
  ],
  jobs: [{ name: 'runner.run', run: async (payload, ctx) => job?.(payload, ctx) }],
  contributes: [
    defaultRules.add({ action: 'runner.call_action', do: 'run' }),
    onMembershipChanged.add(async (ctx, notice) =>
      change?.(ctx, notice.accountId, notice.memberId),
    ),
  ],
});
const grants = Object.fromEntries(
  ['example', 'bridge', 'runner'].map((key) => [
    key,
    { package: `@test/${key}`, reads: key === 'example' ? ['contact'] : [], hosts: [] },
  ]),
);
const setup = (withRules = true) =>
  createTestApp({
    modules: [
      identityModule({ accountRoles: { viewer: [readKey, sendKey], observer: [] } }),
      projects,
      audit,
      inboxModule(),
      defineModule({
        key: 'automation',
        description: 'Makes an approvals screen available in tests.',
      }),
      ...(withRules ? [rules] : []),
      example,
      bridge,
      runner,
    ],
    product: { extensions: grants },
  });

type Flow = Parameters<typeof runAsFlowMember>[1];
let t: TestApp;
let f: MemberFixture;
const flow = (allowed: string[] = [sendKey], memberId = f.viewer): Flow => ({
  accountId: f.accountId,
  memberId,
  flow: { id: uuidv7(), name: 'Private label', runId: uuidv7(), activationId: uuidv7() },
  allowed,
  stepId: 'step-one',
});
const account = (accountId = f.accountId) => ({ params: { accountId } });
const fromJob = async <T>(invoke: (ctx: Ctx) => Promise<T>, base = t.app.ctx()) => {
  let result: T | undefined;
  job = async (_payload, ctx) => {
    result = await invoke(ctx);
  };
  await enqueue(base, 'runner.run');
  await drainJobs(base.app);
  return result;
};
const run = (delegation: Flow, key = sendKey, input = sensitive) =>
  fromJob((ctx) => runAsFlowMember(ctx, delegation, key, input));
const deferred = () => Promise.withResolvers<void>();

async function waitForBlockedQueries(count: number, waitEvent?: string) {
  const observer = new pg.Client({ connectionString: t.app.env.DATABASE_URL });
  await observer.connect();
  try {
    await expect
      .poll(
        async () => {
          const result = await observer.query<{ count: number }>(
            `select count(*)::int from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'
             and ($1::text is null or wait_event = $1)`,
            [waitEvent ?? null],
          );
          return result.rows[0]?.count;
        },
        { timeout: 3_000 },
      )
      .toBe(count);
  } finally {
    await observer.end();
  }
}

beforeAll(async () => {
  t = await setup();
});
afterAll(async () => t?.close());
beforeEach(async () => {
  f = await memberFixture(t);
  memberAction.mockClear();
  afterJob.mockClear();
  change = undefined;
});

describe('a registered job acting for a member', () => {
  it('runs a declared action and reconstructs the actor and reference from the activation', async () => {
    const delegation = flow();
    expect(await run(delegation)).toEqual(succeeded);
    expect(memberAction.mock.calls[0]?.[1]).toMatchObject({
      actor: { kind: 'member', id: f.viewer, accountIds: [f.accountId] },
      flow: {
        flowId: delegation.flow.id,
        name: delegation.flow.name,
        runId: delegation.flow.runId,
        activationId: delegation.flow.activationId,
      },
    });
    expect(memberAction.mock.calls[0]?.[1].actor).toEqual({
      kind: 'member',
      id: f.viewer,
      accountIds: [f.accountId],
    });
  });

  it('stops an undeclared key despite the current right', async () => {
    expect(await run(flow([readKey]))).toEqual({ stopped: 'action_not_declared' });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('stops an offered key outside the calling extension’s uses even with the right and allow-list', async () => {
    const key = 'bridge.next';
    expect(await run(flow([key], f.owner), key)).toEqual({ stopped: 'action_not_declared' });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('checks the calling extension’s grant before a delegated read', async () => {
    const key = 'example.read_private';
    expect(
      await fromJob((ctx) => runAsFlowMember(ctx, flow([key], f.owner), key, account())),
    ).toEqual({
      stopped: 'refused',
    });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it.each(['example.unopted', 'missing.action'])(
    'stops a declared action without an active flow offer (%s)',
    async (key) => {
      expect(await run(flow([key], f.owner), key)).toEqual({ stopped: 'action_not_offered' });
      expect(memberAction).not.toHaveBeenCalled();
    },
  );

  it('stops after the member leaves between two calls', async () => {
    const delegation = flow();
    expect(await run(delegation)).toEqual(succeeded);
    await leaveAccount(await f.ctx(f.viewer), f.accountId);
    expect(await run(delegation)).toEqual({ stopped: 'member_left' });
    expect(memberAction).toHaveBeenCalledTimes(1);
  });

  it.each(['account', 'user'])('requires a live %s even with a membership row', async (deleted) => {
    const em = t.app.orm.em.fork();
    if (deleted === 'account') await setAccountDeleted(em, f.accountId, new Date());
    else await em.nativeDelete(User, { id: f.viewer });
    expect(await run(flow())).toEqual({ stopped: 'member_left' });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('stops when a current member loses the account right in a role edit', async () => {
    const delegation = flow();
    expect(await run(delegation)).toEqual(succeeded);
    await saveRole(await f.ctx(), f.accountId, 'viewer', [readKey]);
    expect(await run(delegation)).toEqual({ stopped: 'right_lost' });
    expect(memberAction).toHaveBeenCalledTimes(1);
  });

  it('stops when a current member loses their individual action grant', async () => {
    const delegation = flow();
    const owner = await f.ctx();
    await setRights(owner, f.accountId, f.viewer, {
      role: 'observer',
      rights: [{ gives: sendKey }],
    });
    expect(await run(delegation)).toEqual(succeeded);
    await setRights(owner, f.accountId, f.viewer, { role: 'observer', rights: [] });
    expect(await run(delegation)).toEqual({ stopped: 'right_lost' });
    expect(memberAction).toHaveBeenCalledTimes(1);
  });

  it('notifies transaction listeners of role edits and membership or grant changes', async () => {
    const notices: string[][] = [];
    change = async (ctx, accountId, userId) => {
      expect(ctx.em.isInTransaction()).toBe(true);
      notices.push([accountId, userId ?? 'missing']);
    };
    const owner = await f.ctx();
    await saveRole(owner, f.accountId, 'viewer', [readKey]);
    await removeRole(owner, f.accountId, 'viewer');
    await setRights(owner, f.accountId, f.viewer, {
      role: 'observer',
      rights: [{ gives: sendKey }],
    });
    await leaveAccount(await f.ctx(f.viewer), f.accountId);
    await owner.em.transactional(async (em) => {
      const ctx = { ...owner, em };
      await lockAccount(ctx, f.accountId);
      await clearPartRights(ctx, f.accountId, f.part);
    });
    expect(notices).toEqual([
      ...Array.from({ length: 4 }, () => [f.accountId, f.viewer]),
      [f.accountId, f.manager],
    ]);
  });

  it('two jobs wait for an in-flight revocation and neither starts after it commits', async () => {
    const edited = deferred();
    const commit = deferred();
    change = async () => {
      edited.resolve();
      await commit.promise;
    };
    const writer = saveRole(await f.ctx(), f.accountId, 'viewer', []);
    await Promise.race([
      edited.promise,
      writer.then(() => {
        throw new Error('The role edit did not notify its listener');
      }),
    ]);
    const first = flow();
    const second = flow();
    const started = [deferred(), deferred()];
    const answers: unknown[] = [];
    job = async (_payload, ctx) => {
      const index = answers.length;
      answers.push(undefined);
      started[index]?.resolve();
      answers[index] = await runAsFlowMember(ctx, index === 0 ? first : second, sendKey, sensitive);
    };
    const workers: Promise<void>[] = [];
    try {
      for (const start of started) {
        await enqueue(t.app.ctx(), 'runner.run');
        workers.push(drainJobs(t.app));
        await start.promise;
      }
      await waitForBlockedQueries(2);
      expect(memberAction).not.toHaveBeenCalled();
    } finally {
      commit.resolve();
      await writer;
      await Promise.all(workers);
    }
    expect(answers).toEqual([{ stopped: 'right_lost' }, { stopped: 'right_lost' }]);
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('waits on the member row and sees a revocation committed after the account read', async () => {
    const removed = deferred();
    const commit = deferred();
    const writer = t.app.orm.em.fork().transactional(async (em) => {
      // Isolate the member lock by changing the row without locking the account first.
      await em.nativeDelete(AccountMember, { accountId: f.accountId, userId: f.viewer });
      removed.resolve();
      await commit.promise;
    });
    await Promise.race([removed.promise, writer]);
    const worker = run(flow());
    try {
      await waitForBlockedQueries(1, 'transactionid');
    } finally {
      commit.resolve();
      await writer;
      await worker;
    }
    expect(await worker).toEqual({ stopped: 'member_left' });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('stops a rights-only membership, even when its grant names the exact part', async () => {
    await f.rights(f.viewer, '', [{ gives: partKey, part: f.part }]);
    expect(await run(flow([partKey]), partKey, project(f.part.id))).toEqual({
      stopped: 'member_left',
    });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('requires the account-wide action right even with a grant for the exact part', async () => {
    const owner = await f.ctx();
    const delegation = flow([partKey]);
    const input = project(f.part.id);
    await setRights(owner, f.accountId, f.viewer, {
      role: 'observer',
      rights: [{ gives: partKey, part: f.part }],
    });
    expect(await run(delegation, partKey, input)).toEqual({ stopped: 'right_lost' });
    expect(memberAction).not.toHaveBeenCalled();
    await setRights(owner, f.accountId, f.viewer, {
      role: 'observer',
      rights: [{ gives: partKey }],
    });
    expect(await run(delegation, partKey, input)).toEqual(succeeded);
  });

  it('checks a part in the delegated account and refuses a part in another account', async () => {
    const em = t.app.orm.em.fork();
    em.create(AccountMember, { accountId: f.otherId, userId: f.owner, role: 'owner' });
    await em.flush();
    const delegation = flow([partKey], f.owner);
    expect(await run(delegation, partKey, project(f.part.id))).toEqual(succeeded);
    expect(await run(delegation, partKey, project(f.elsewhere.id))).toEqual({ stopped: 'refused' });
    expect(memberAction).toHaveBeenCalledTimes(1);
  });

  it('checks an explicit different account even when the route has no part', async () => {
    const delegation = flow([readKey]);
    expect(await fromJob((ctx) => runAsFlowMember(ctx, delegation, readKey, account()))).toEqual(
      succeeded,
    );
    expect(
      await fromJob((ctx) => runAsFlowMember(ctx, delegation, readKey, account(f.otherId))),
    ).toEqual({
      stopped: 'refused',
    });
    expect(memberAction).toHaveBeenCalledTimes(1);
  });

  it('still enforces normal access and input checks', async () => {
    const admin = 'example.operator_only';
    expect(await run(flow([admin], f.owner), admin)).toEqual({ stopped: 'refused' });
    expect(await fromJob((ctx) => runAsFlowMember(ctx, flow(), sendKey, {}))).toEqual({
      stopped: 'refused',
    });
    expect(memberAction).not.toHaveBeenCalled();
  });

  it.each([
    ['example.outer', sendKey],
    ['example.chained', 'bridge.next'],
  ])(
    'keeps the original allow-list and reference when %s dispatches',
    async (outerKey, innerKey) => {
      const delegation = flow([outerKey], f.owner);
      expect(await run(delegation, outerKey)).toEqual({ stopped: 'action_not_declared' });
      expect(memberAction).not.toHaveBeenCalled();
      expect(await run({ ...delegation, allowed: [outerKey, innerKey] }, outerKey)).toEqual(
        succeeded,
      );
      expect(memberAction.mock.calls[0]?.[1].flow).toMatchObject({
        flowId: delegation.flow.id,
        runId: delegation.flow.runId,
        activationId: delegation.flow.activationId,
      });
    },
  );

  it('rolls back earlier effects when a nested stop is caught by the handler', async () => {
    const key = 'example.catches_stop';
    expect(await run(flow([key], f.owner), key)).toEqual({ stopped: 'action_not_declared' });
    expect(memberAction).not.toHaveBeenCalled();
    expect(afterJob).not.toHaveBeenCalled();
  });

  it('does not let a request or a machine-authenticated job choose a member', async () => {
    const body = { key: sendKey, flow: flow(), input: sensitive, delegate: true };
    const machine = { kind: 'client', id: 'test-key', via: 'api-key' } as const;
    for (const actor of [await f.actor(), machine]) {
      const result = await t.server.inject({
        method: 'POST',
        url: request.path,
        headers: actAs(actor),
        payload: body,
      });
      expect(result.statusCode).toBe(403);
    }
    expect(
      await fromJob(
        async (ctx) => {
          await expect(runAsFlowMember(ctx, flow(), sendKey, sensitive)).rejects.toMatchObject({
            code: 'forbidden',
          });
          ctx.actor = null;
          await expect(runAsFlowMember(ctx, flow(), sendKey, sensitive)).rejects.toMatchObject({
            code: 'forbidden',
          });
          return true;
        },
        t.app.ctx({ actor: machine }),
      ),
    ).toBe(true);
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('ignores a forged flow in a request body and in the job payload', async () => {
    const actor = await f.actor();
    const result = await t.server.inject({
      method: 'POST',
      url: request.path,
      headers: actAs(actor),
      payload: { key: sendKey, flow: flow([]), input: sensitive, delegate: false },
    });
    expect(result.statusCode).toBe(200);
    job = async (payload, ctx) => {
      expect(payload).toHaveProperty('flow');
      expect(ctx.flow).toBeUndefined();
      await runAction(ctx, sendKey, sensitive);
    };
    await enqueue(t.app.ctx({ actor }), 'runner.run', {
      flow: flow([]),
      actor: { kind: 'system' },
    });
    await drainJobs(t.app);
    expect(memberAction).toHaveBeenCalledTimes(2);
    for (const [, ctx] of memberAction.mock.calls) {
      expect(ctx.flow).toBeUndefined();
      expect(ctx.actor).toEqual(actor);
    }
  });

  it.each([
    ['no matching rule', 'example.held'],
    ['an always-human mark', 'example.human'],
  ])('holds %s without making approval snapshots', async (_condition, key) => {
    expect(await run(flow([key], f.owner), key)).toEqual({ stopped: 'ask_first' });
    expect(memberAction).not.toHaveBeenCalled();
    expect(await t.app.orm.em.fork().count(InboxItem)).toBe(0);
  });

  it('refuses a direct approval snapshot request from an opted-in handler', async () => {
    expect(await run(flow(['example.snapshot'], f.owner), 'example.snapshot')).toEqual({
      stopped: 'refused',
    });
    expect(memberAction).not.toHaveBeenCalled();
    expect(await t.app.orm.em.fork().count(InboxItem)).toBe(0);
  });

  it('keeps a matching refusal and fails closed even for a read without the rules package', async () => {
    const key = 'example.refused';
    expect(await run(flow([key], f.owner), key)).toEqual({ stopped: 'refused' });
    const bare = await setup(false);
    try {
      const other = await memberFixture(bare);
      const delegation = { ...flow([readKey]), accountId: other.accountId, memberId: other.viewer };
      expect(
        await fromJob(
          (ctx) => runAsFlowMember(ctx, delegation, readKey, account(other.accountId)),
          bare.app.ctx(),
        ),
      ).toEqual({ stopped: 'refused' });
      expect(
        await fromJob(
          (ctx) => runAsFlowMember(ctx, { ...delegation, allowed: [sendKey] }, sendKey, sensitive),
          bare.app.ctx(),
        ),
      ).toEqual({ stopped: 'refused' });
    } finally {
      await bare.close();
    }
    expect(memberAction).not.toHaveBeenCalled();
  });

  it('audits one stop per run, step and reason', async () => {
    const delegation = flow();
    expect(await run(delegation)).toEqual(succeeded);
    const stopped = { ...delegation, allowed: [] };
    expect(await run(stopped)).toEqual({ stopped: 'action_not_declared' });
    expect(await run(stopped)).toEqual({ stopped: 'action_not_declared' });
    const rows = await t.app.orm.em.fork().find(
      AuditLog,
      { via: `flow:${delegation.flow.id}` },
      {
        orderBy: { at: 'asc' },
      },
    );
    const references = { runId: delegation.flow.runId, activationId: delegation.flow.activationId };
    expect(
      rows.map(({ action, actorKind, actorId, objectId, screen, result, detail }) => ({
        action,
        actorKind,
        actorId,
        objectId,
        screen,
        result,
        detail,
      })),
    ).toEqual([
      {
        action: sendKey,
        actorKind: 'member',
        actorId: f.viewer,
        objectId: null,
        screen: null,
        result: 'ok',
        detail: references,
      },
      {
        action: sendKey,
        actorKind: 'member',
        actorId: f.viewer,
        objectId: null,
        screen: null,
        result: 'denied',
        detail: { ...references, reason: 'action_not_declared', stepId: delegation.stepId },
      },
    ]);
    await run({ ...stopped, stepId: 'another-step' });
    await setRights(await f.ctx(), f.accountId, f.viewer, { role: 'observer', rights: [] });
    expect(await run(delegation)).toEqual({ stopped: 'right_lost' });
    expect(await run(delegation)).toEqual({ stopped: 'right_lost' });
    expect(
      await t.app.orm.em.fork().count(AuditLog, {
        via: `flow:${delegation.flow.id}`,
        action: sendKey,
        result: 'denied',
      }),
    ).toBe(3);
  });

  it('audits a sensitive read and its handler with object IDs and without private detail', async () => {
    const delegation = flow([readKey]);
    expect(await fromJob((ctx) => runAsFlowMember(ctx, delegation, readKey, account()))).toEqual(
      succeeded,
    );
    const via = `flow:${delegation.flow.id}`;
    const detail = { runId: delegation.flow.runId, activationId: delegation.flow.activationId };
    const rows = await t.app.orm.em.fork().find(AuditLog, { via }, { orderBy: { action: 'asc' } });
    expect(
      rows.map(({ action, objectType, objectId, detail }) => ({
        action,
        objectType,
        objectId,
        detail,
      })),
    ).toEqual([
      { action: 'example.read_record', objectType: 'record', objectId: f.accountId, detail },
      { action: readKey, objectType: 'account', objectId: f.accountId, detail },
    ]);
  });

  const contactId = uuidv7();
  it.each([
    ['contactId', contactId, 'contact', contactId],
    ['id', contactId, 'id', contactId],
    ['address', 'person@example.test', null, null],
    ['address', 'a-private-token', null, null],
    ['address', 'some private text', null, null],
    ['address', contactId, null, null],
    ['id', 'not-a-uuid', null, null],
  ] as const)('audits %s=%s consistently on success and stop', async (param, value, type, id) => {
    const key = `example.read_${param.toLowerCase()}`;
    const sensitiveKey = `${key}_sensitive`;
    const delegation = flow([key, sensitiveKey], f.owner);
    const input = { params: { [param]: value } };
    const call = (action: string) =>
      fromJob((ctx) => runAsFlowMember(ctx, delegation, action, input));
    expect(await call(key)).toEqual(succeeded);
    expect(await call(sensitiveKey)).toEqual(succeeded);
    memberAction.mockRejectedValueOnce(new AppError('forbidden'));
    expect(await call(key)).toEqual({ stopped: 'refused' });

    const rows = await t.app.orm.em.fork().find(AuditLog, { via: `flow:${delegation.flow.id}` });
    const object = { objectType: type, objectId: id };
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: key, result: 'ok', ...object }),
        expect.objectContaining({ action: sensitiveKey, result: 'ok', ...object }),
        expect.objectContaining({ action: key, result: 'denied', ...object }),
      ]),
    );
  });

  it('audits the same flow stop for each member', async () => {
    const delegation = flow([]);
    const stopped = { stopped: 'action_not_declared' };
    expect(await run(delegation)).toEqual(stopped);
    expect(await run({ ...delegation, memberId: f.owner })).toEqual(stopped);

    const rows = await t.app.orm.em.fork().find(AuditLog, {
      via: `flow:${delegation.flow.id}`,
      result: 'denied',
    });
    expect(rows.map(({ actorId }) => actorId).sort()).toEqual([f.viewer, f.owner].sort());
  });

  it('audits a stop once when two workers stop at the same step', async () => {
    const delegation = flow([]);
    const recorded = deferred();
    const commit = deferred();
    const answers: unknown[] = [];
    await enqueue(t.app.ctx(), 'runner.run');
    job = async (_payload, ctx) => {
      const index = answers.push(undefined) - 1;
      answers[index] = await runAsFlowMember(ctx, delegation, sendKey, sensitive);
      if (index === 0) {
        recorded.resolve();
        await commit.promise;
      }
    };
    const first = drainJobs(t.app);
    let second: Promise<void> | undefined;
    try {
      await Promise.race([recorded.promise, first]);
      await enqueue(t.app.ctx(), 'runner.run');
      second = drainJobs(t.app);
      await waitForBlockedQueries(1, 'advisory');
    } finally {
      commit.resolve();
      await Promise.all([first, second]);
    }
    expect(answers).toEqual([
      { stopped: 'action_not_declared' },
      { stopped: 'action_not_declared' },
    ]);
    expect(await t.app.orm.em.fork().count(AuditLog, { via: `flow:${delegation.flow.id}` })).toBe(
      1,
    );
  });

  it('rethrows an unexpected error and leaves its text and input out of the audit', async () => {
    const key = 'example.broken';
    const delegation = flow([key], f.owner);
    await fromJob(async (ctx) => {
      await expect(runAsFlowMember(ctx, delegation, key, sensitive)).rejects.toThrow(
        'private error text',
      );
    });
    const rows = await t.app.orm.em.fork().find(AuditLog, { via: `flow:${delegation.flow.id}` });
    expect(rows).toMatchObject([
      {
        action: key,
        result: 'error',
        detail: {
          runId: delegation.flow.runId,
          activationId: delegation.flow.activationId,
        },
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain('person@example.test');
    expect(JSON.stringify(rows)).not.toContain('token-keep-private');
  });

  it('keeps a delegated error out of the worker log and job failure text', async () => {
    const key = 'example.broken';
    const log = vi.spyOn(t.app.log, 'error');
    try {
      await expect(run(flow([key], f.owner), key)).rejects.toMatchObject({ code: 'internal' });
      expect(log.mock.calls).toHaveLength(1);
      expect(JSON.stringify(log.mock.calls)).not.toContain('person@example.test');
    } finally {
      log.mockRestore();
    }
  });

  it('never queues the delegated actor or flow authority on an ordinary enqueue', async () => {
    const key = 'example.delayed';
    expect(await run(flow([key], f.owner), key)).toEqual(succeeded);
    expect(afterJob.mock.calls[0]?.[0]).toEqual({ recordId: 'test' });
    expect(afterJob.mock.calls[0]?.[1].actor).toBeNull();
    expect(afterJob.mock.calls[0]?.[1].flow).toBeUndefined();
  });
});
