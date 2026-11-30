import { inspect } from 'node:util';
import type { Actor } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, disconnect } from './connect.ts';
import { counts, list } from './list.ts';
import { MailboxRefused } from './refusal.ts';
import { send } from './send.ts';
import {
  ACCOUNT,
  connectInput,
  type Fixture,
  fakeMail,
  mail,
  member,
  OTHER_ACCOUNT,
  owner,
  start,
  stranger,
} from './test/fixture.ts';

const refused = (promise: Promise<unknown>) =>
  promise.then(
    () => 'passed',
    (error: { code?: string }) => (error.code === 'forbidden' ? 'forbidden' : `other: ${error}`),
  );

/** Every actor that is not a member of the account or an operator, and the operator's variants that may not. */
const NOT_PEOPLE: Record<string, Actor | null> = {
  nobody: null,
  client: { kind: 'client', id: owner.id, roles: ['owner'] },
  machine: { kind: 'machine', id: owner.id, accountId: ACCOUNT },
  addedKind: { kind: 'robot' as never, id: owner.id, accountId: ACCOUNT },
  apiKey: { ...owner, via: 'api-key' },
  mcpOperator: { ...owner, via: 'mcp' },
  mcpMember: { ...member, via: 'mcp' },
  preview: { ...owner, preview: {} },
  noSecondStep: { ...owner, needsTwoFactor: true },
  rightsOnly: { kind: 'member', id: member.id, accountIds: [], rightsOnlyAccountIds: [ACCOUNT] },
};

describe('who may call', () => {
  let f: Fixture;
  const lib = fakeMail();

  beforeAll(async () => {
    f = await start();
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
    lib.seen.options.length = 0;
  });

  it('row 25: a refused foreign mailbox leaves no address or host in the caller identity map', async () => {
    const address = 'foreign-address-canary@example.test';
    const host = 'foreign-host-canary.example.test';
    const smtp = fakeMail(async () => [{ address: '8.8.8.8', family: 4 }]);
    const { id } = await connect(
      smtp.deps,
      f.ctx(owner),
      connectInput({
        address,
        account: OTHER_ACCOUNT,
        smtp: { host, port: 465, security: 'tls' },
      }),
    );
    const ctx = f.ctx(member);
    expect(await refused(send(smtp.deps, ctx, id, mail))).toBe('forbidden');
    expect(await refused(disconnect(ctx, id))).toBe('forbidden');
    const cached = inspect(ctx.em.getUnitOfWork().getIdentityMap().values(), {
      depth: null,
      showHidden: true,
      customInspect: false,
    });
    expect(cached).not.toContain(address);
    expect(cached).not.toContain(host);
  });

  it('row 25: only a member of the owning account, or an operator, may call each function', async () => {
    const { id } = await connect(lib.deps, f.ctx(member), connectInput());
    lib.seen.options.length = 0;
    for (const [name, actor] of Object.entries(NOT_PEOPLE)) {
      const ctx = f.ctx(actor);
      const answers = [
        await refused(connect(lib.deps, ctx, connectInput({ address: 'z@mail.example.com' }))),
        await refused(list(ctx, { account: ACCOUNT })),
        await refused(send(lib.deps, ctx, id, mail)),
        await refused(disconnect(ctx, id)),
        await refused(counts(ctx, { account: ACCOUNT })),
      ];
      expect([name, answers]).toEqual([name, Array(5).fill('forbidden')]);
    }
    expect(lib.seen.options).toEqual([]); // refused before anything reached the mail server
    expect((await list(f.ctx(member), { account: ACCOUNT })).length).toBe(1);
    // a member of another account
    for (const answer of [
      refused(connect(lib.deps, f.ctx(stranger), connectInput({ address: 'z@mail.example.com' }))),
      refused(list(f.ctx(stranger), { account: ACCOUNT })),
      refused(send(lib.deps, f.ctx(stranger), id, mail)),
      refused(disconnect(f.ctx(stranger), id)),
      refused(counts(f.ctx(stranger), { account: ACCOUNT })),
    ])
      expect(await answer).toBe('forbidden');
    // an operator may, for any account
    expect(await refused(list(f.ctx(owner), { account: ACCOUNT }))).toBe('passed');
    expect(await refused(counts(f.ctx(owner), { account: OTHER_ACCOUNT }))).toBe('passed');
    expect(await refused(send(lib.deps, f.ctx(owner), id, mail))).toBe('passed');
  });

  it('row 25: the counts also answer a job, and nothing else without a person', async () => {
    await connect(lib.deps, f.ctx(member), connectInput());
    const job = { name: 'product.meter', key: 'k' };
    expect(await counts(f.ctx(null, { job }), {})).toEqual({ connected: 0, total: 1 });
    expect(await counts(f.ctx(null, { job }), { account: ACCOUNT })).toEqual({
      connected: 0,
      total: 1,
    });
    expect(await refused(counts(f.ctx(null), {}))).toBe('forbidden');
    expect(await refused(counts(f.ctx(member, { job }), {}))).toBe('forbidden'); // a member still needs an account
    // a job may count, never list, send or connect
    expect(await refused(list(f.ctx(null, { job }), { account: ACCOUNT }))).toBe('forbidden');
  });

  it('row 26: the module has no route, so no key or agent has a door to it', async () => {
    const module = f.t.app.modules.find((m) => m.key === 'mailboxes');
    expect(module).toBeDefined();
    expect(module?.routes ?? []).toEqual([]);
    const routes = f.t.app.modules.flatMap((m) => (m.routes ?? []).map(({ route }) => route.path));
    expect(routes.filter((path) => /mailbox/i.test(path))).toEqual([]);
  });

  it('row 40: malformed and uppercase mailbox IDs behave like missing IDs', async () => {
    const ctx = f.ctx(member);
    const { id } = await connect(lib.deps, ctx, connectInput());
    lib.seen.options.length = 0;
    for (const invalid of ['caller-text-canary', id.toUpperCase(), null as never]) {
      const refused = await send(lib.deps, ctx, invalid, mail).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(MailboxRefused);
      expect(refused).toMatchObject({ reason: 'unavailable', message: 'unavailable' });
      await expect(disconnect(ctx, invalid)).resolves.toEqual({ disconnected: false });
    }
    expect(lib.seen.options).toEqual([]);
    expect((await list(ctx, { account: ACCOUNT })).map((row) => row.id)).toEqual([id]);
  });

  it('row 41: list and counts use the same account they authorized', async () => {
    const ctx = f.ctx(member);
    const { id } = await connect(lib.deps, ctx, connectInput());
    await connect(
      lib.deps,
      f.ctx(),
      connectInput({ account: OTHER_ACCOUNT, address: 'a@b.example' }),
    );
    await connect(
      lib.deps,
      f.ctx(),
      connectInput({ account: OTHER_ACCOUNT, address: 'c@b.example' }),
    );
    let reads = 0;
    const query = {
      get account() {
        return ++reads === 1 ? ACCOUNT : OTHER_ACCOUNT;
      },
    };
    expect((await list(ctx, query)).map((row) => row.id)).toEqual([id]);
    expect(reads).toBe(1);
    reads = 0;
    expect(await counts(ctx, query)).toEqual({ connected: 0, total: 1 });
    expect(reads).toBe(1);
  });

  const accountFilters = [
    { name: 'list', query: list, method: 'find' },
    { name: 'counts', query: counts, method: 'execute' },
  ] as const;

  it.each(accountFilters)(
    'row 42: $name refuses malformed account filters before querying',
    async ({ query, method }) => {
      const ctx = f.ctx();
      const db = vi.spyOn(ctx.em, method);
      for (const account of [
        'account-filter-canary',
        OTHER_ACCOUNT.toUpperCase(),
        '',
        42 as never,
      ]) {
        await expect(query(ctx, { account })).rejects.toMatchObject({
          name: 'MailboxRefused',
          reason: 'name',
          message: 'name',
        });
      }
      expect(db).not.toHaveBeenCalled();
    },
  );

  it.each(accountFilters)(
    'row 42: $name closes database failures without driver text',
    async ({ query, method }) => {
      const ctx = f.ctx();
      const driver = new Error('driver-canary', { cause: new Error('cause-canary') });
      vi.spyOn(ctx.em, method).mockRejectedValue(driver);
      const error = await query(ctx, { account: ACCOUNT }).catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(MailboxRefused);
      expect(error).toMatchObject({ reason: 'unavailable', message: 'unavailable' });
      expect((error as Error).cause).toBeUndefined();
      expect(String((error as Error).stack)).not.toContain('canary');
    },
  );

  it("row 39: an operator-owned mailbox is an operator's alone", async () => {
    const { id } = await connect(lib.deps, f.ctx(owner), connectInput({ account: null }));
    for (const actor of [member, stranger]) {
      const ctx = f.ctx(actor);
      expect([
        await refused(list(ctx, { account: null })),
        await refused(send(lib.deps, ctx, id, mail)),
        await refused(disconnect(ctx, id)),
        await refused(counts(ctx, { account: null })),
        await refused(counts(ctx, {})),
        await refused(
          connect(lib.deps, ctx, connectInput({ account: null, address: 'q@mail.example.com' })),
        ),
      ]).toEqual(Array(6).fill('forbidden'));
    }
    expect((await list(f.ctx(owner), { account: null })).map((m) => m.account)).toEqual([null]);
    expect(await counts(f.ctx(owner), { account: null })).toEqual({ connected: 0, total: 1 });
    expect(await disconnect(f.ctx(owner), id)).toEqual({ disconnected: true });
  });
});
