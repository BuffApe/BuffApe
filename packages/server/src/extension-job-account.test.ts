import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  type Actor,
  type Ctx,
  defineExtension,
  defineModule,
  enqueue,
  extensionHandlerOf,
  hookPoint,
} from './index.ts';
import { createTestApp, drainJobs, type TestApp } from './testing.ts';

const A = '01928c6e-0000-7000-8000-0000000000aa';
const B = '01928c6e-0000-7000-8000-0000000000bb';
const source = hookPoint<(ctx: Ctx, input: { name: string; payload?: unknown }) => Promise<void>>(
  'source.arrived',
  'all',
  { extensionContext: true },
);
/** What each run of the extension's job saw as the handler's bound account. */
const seen: { payload: unknown; account: string | undefined; key: string | undefined }[] = [];
let t: TestApp;

const box = defineExtension({
  key: 'box',
  description: 'Queues a job from its hook.',
  contributes: [
    source.add(async (ctx, { name, payload }) => {
      // A handler can set the field, not the account its scope was bound to.
      ctx.accountId = B;
      await enqueue(ctx, name, payload ?? {}, { key: 'k' });
    }),
  ],
  jobs: [
    {
      name: 'box.copy',
      run: async (payload, ctx) => {
        const handler = extensionHandlerOf(ctx);
        seen.push({ payload, account: handler?.accountId, key: handler?.key });
        if ((payload as { child?: boolean }).child) await enqueue(ctx, 'box.leaf', {});
      },
    },
    {
      name: 'box.leaf',
      run: async (_payload, ctx) =>
        void seen.push({ payload: 'leaf', account: extensionHandlerOf(ctx)?.accountId, key: 'x' }),
    },
  ],
});

beforeAll(async () => {
  t = await createTestApp({
    modules: [defineModule({ key: 'source', description: 'Hands off.' }), box],
    product: { extensions: { box: { package: '@test/box' } } },
  });
}, 120_000);
beforeEach(async () => {
  seen.length = 0;
  await t.app.orm.em.fork().execute('delete from buffcore_jobs');
});
afterAll(async () => t?.close());

/** Run the hook as the source hands off work, inside its transaction. */
async function handOff(
  accountId: string | undefined,
  name = 'box.copy',
  payload?: unknown,
  actor: Actor | null = null,
) {
  const ctx = t.app.ctx({ actor });
  await ctx.em.transactional(async (em) => {
    await source.call(
      t.app,
      { ...ctx, em, ...(accountId ? { accountId } : {}) },
      { name, payload },
    );
  });
}
const accountColumn = async () =>
  (
    await t.app.orm.em
      .fork()
      .execute<{ account_id: string | null }[]>('select account_id from buffcore_jobs')
  ).map((row) => row.account_id);

it('carries the account its hook was bound to, and binds the job handler to it', async () => {
  await handOff(A);
  expect(await accountColumn()).toEqual([A]);
  await drainJobs(t.app);
  expect(seen).toEqual([{ payload: {}, account: A, key: 'box' }]);
});

it('leaves a job queued with no bound account unbound, as before', async () => {
  await handOff(undefined);
  await t.app.ctx().em.fork().execute('select 1');
  expect(await accountColumn()).toEqual([null]);
  await drainJobs(t.app);
  expect(seen).toEqual([{ payload: {}, account: undefined, key: 'box' }]);
  await enqueue(t.app.ctx(), 'box.copy', {}, { key: 'system' });
  expect(await accountColumn()).toEqual([null]);
  await drainJobs(t.app);
  expect(seen.at(-1)?.account).toBeUndefined();
});

it('keeps taking the account from the actor when none was bound, as before', async () => {
  const actors: Actor[] = [
    { kind: 'member', id: 'm1', accountIds: [A] },
    { kind: 'operator', id: 'o1', roles: ['owner'], accountIds: [A] },
  ];
  for (const actor of actors) {
    await enqueue(t.app.ctx({ actor }), 'box.copy', {}, { key: actor.kind });
  }
  expect(await accountColumn()).toEqual([null, null]);
  await drainJobs(t.app);
  expect(seen.map((run) => run.account)).toEqual([A, A]);
});

it('cannot be changed by the job payload, the handler or ctx fields it sets', async () => {
  await handOff(A, 'box.copy', { accountId: B, account_id: B, actingAccountId: B });
  await drainJobs(t.app);
  expect(seen).toHaveLength(1);
  expect(seen[0]?.account).toBe(A);
});

it('does not let a later enqueue under the same key change a waiting job’s account', async () => {
  await handOff(A);
  await handOff(B);
  await handOff(undefined);
  expect(await accountColumn()).toEqual([A]);
  await drainJobs(t.app);
  expect(seen.map((run) => run.account)).toEqual([A]);
});

it('prefers the account its hook was bound to over the one its actor would give', async () => {
  await handOff(A, 'box.copy', {}, { kind: 'member', id: 'm2', accountIds: [B] });
  await drainJobs(t.app);
  expect(seen.map((run) => run.account)).toEqual([A]);
});

it('hands the account on to a job the job queues', async () => {
  await handOff(A, 'box.copy', { child: true });
  await drainJobs(t.app);
  expect(seen.map((run) => run.account)).toEqual([A, A]);
});

/** An extension whose hook queues its job from a copy of its context, as products' code does. */
async function fromCopy(copy: (ctx: Ctx) => Ctx, actor: Actor | null = null) {
  const hook = hookPoint<(ctx: Ctx) => Promise<void>>('copy.arrived', 'all', {
    extensionContext: true,
  });
  const copying = defineExtension({
    key: 'copying',
    description: 'Copies its context.',
    contributes: [hook.add(async (inner) => void (await enqueue(copy(inner), 'copying.job', {})))],
    jobs: [{ name: 'copying.job', run: async () => undefined }],
  });
  const other = await createTestApp({
    modules: [defineModule({ key: 'copy', description: 'Hands off.' }), copying],
    product: { extensions: { copying: { package: '@test/copying' } } },
  });
  try {
    const c = other.app.ctx({ actor });
    await c.em.transactional(async (em) => hook.call(other.app, { ...c, em, accountId: A }));
    const rows = await other.app.orm.em
      .fork()
      .execute<{ account_id: string | null }[]>('select account_id from buffcore_jobs');
    return rows.map((row) => row.account_id);
  } finally {
    await other.close();
  }
}

it('keeps the account through a plain copy, a replaced em and an actor override', async () => {
  const member: Actor = { kind: 'member', id: 'm3', accountIds: [B] };
  expect(await fromCopy((ctx) => ({ ...ctx }))).toEqual([A]);
  expect(await fromCopy((ctx) => ({ ...ctx, em: ctx.em.fork() }))).toEqual([A]);
  expect(await fromCopy((ctx) => ({ ...ctx, actor: member, accountId: B }))).toEqual([A]);
  expect(await fromCopy((ctx) => Object.create(ctx) as Ctx)).toEqual([A]);
}, 120_000);

it('fails closed: a context that names the extension but lost its binding carries the account it gives', async () => {
  const strip = (ctx: Ctx): Ctx => {
    const { extension, accountId, actor, app, em, requestId, locale, t: tr, log } = ctx;
    return { extension, accountId, actor, app, em, requestId, locale, t: tr, log } as Ctx;
  };
  expect(await fromCopy(strip)).toEqual([A]);
  // With nothing to give, and not an extension's context at all, it stays unbound as before.
  expect(await fromCopy((ctx) => ({ ...strip(ctx), extension: undefined }) as Ctx)).toEqual([null]);
}, 120_000);
