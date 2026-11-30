// Rules and approvals (AUTOMATION.md): a package's default rules, an Owner's rules replacing them
// (read through a short cache), a rule refusing, a rule holding a person's call (people meet rules
// too), an always-human action never running for a machine, approvers by role, an approved call
// running as who asked, a draft edited, a rejection; with no screen to approve them, held calls
// refused; and what the start refuses. Made-up IDs and names only.
import { ok, route, zId } from '@buffcore/contracts';
import { type Actor, callerAccountId, createApp, defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp, testEnv } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { automationModule } from '../automation/manifest.ts';
import { Account, AccountMember, Operator, User } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { InboxItem } from '../inbox/entities.ts';
import { inboxModule } from '../inbox/manifest.ts';
import { requestApproval, ruleFor } from './index.ts';
import rules from './manifest.ts';
import { defaultRules, RULES_CACHE_MS } from './store.ts';

const ORDER = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
const KEY = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c01';
const ACCOUNT = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c02';
const owner: Actor = {
  kind: 'operator',
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c11',
  roles: ['owner'],
};
const support: Actor = {
  kind: 'operator',
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c12',
  roles: ['support'],
};
const other: Actor = {
  kind: 'operator',
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c13',
  roles: ['support'],
};
/** An operator no rule names as an approver. */
const writer: Actor = {
  kind: 'operator',
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c15',
  roles: ['content'],
};
const key: Actor = {
  kind: 'client',
  id: KEY,
  roles: ['support'],
  via: 'api-key',
  credentialId: KEY,
};
const agent: Actor = { kind: 'agent', id: 'till.helper' };
const member: Actor = {
  kind: 'member',
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c14',
  accountIds: [ACCOUNT],
};

/** Automation › AI drafts, the screen that lists waiting calls (`APPROVALS_SCREEN`). */
const screen = [
  aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
  automationModule({
    classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
  }),
];

const ran: string[] = [];

const refund = route({
  method: 'POST',
  path: '/v1/admin/orders/:orderId/refund',
  params: z.object({ orderId: zId }),
  body: z.object({ amount: z.number().int().min(1) }),
  response: ok,
  roles: ['support'],
  name: 'refund_order',
  action: { risk: 'high' },
  mcp: true,
});
const closeTill = route({
  method: 'POST',
  path: '/v1/admin/till/close',
  response: ok,
  roles: ['support'],
  name: 'close_till',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
});
const countTill = route({
  method: 'GET',
  path: '/v1/admin/till',
  response: ok,
  roles: ['support'],
  name: 'count_till',
});
/** A member's own action, for the account they act for. */
const tip = route({
  method: 'POST',
  path: '/v1/till/tip',
  body: z.object({ amount: z.number().int().min(1) }),
  response: ok,
  name: 'leave_tip',
  action: { risk: 'low' },
});

/** A till: refunds above 500 are refused by default. */
const till = defineModule({
  key: 'till',
  description: 'A till, for testing rules.',
  routes: [
    handle(refund, async ({ body }, ctx) => {
      ran.push(`refund ${body.amount} as ${ctx.actor?.id}`);
      return { ok: true };
    }),
    handle(closeTill, async (_req, ctx) => {
      ran.push(`close as ${ctx.actor?.id}`);
      return { ok: true };
    }),
    handle(countTill, async () => ({ ok: true })),
    handle(tip, async ({ body }, ctx) => {
      ran.push(`tip ${body.amount} as ${ctx.actor?.id} for ${callerAccountId(ctx)}`);
      return { ok: true };
    }),
  ],
  contributes: [
    defaultRules.add({
      action: 'till.refund_order',
      when: [['body.amount', '>', 500]],
      do: 'refuse',
    }),
  ],
  catalog: { en: { 'till.actions.refund_order': 'Refund an order' }, es: {} },
});

describe('rules and approvals', () => {
  let t: TestApp;

  const send = (actor: Actor, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    t.server.inject({ method, url, headers: actAs(actor), ...(payload ? { payload } : {}) });
  const refundAs = (actor: Actor, amount: number) =>
    send(actor, 'POST', `/v1/admin/orders/${ORDER}/refund`, { amount });
  const setRules = (action: string, list: object[] | null, actor = owner) =>
    send(actor, 'PUT', `/v1/admin/rules/${action}`, { rules: list });
  const approve = (itemId: string, actor: Actor, payload: object = {}) =>
    send(actor, 'POST', `/v1/admin/approvals/${itemId}/approve`, payload);
  const reject = (itemId: string, actor: Actor) =>
    send(actor, 'POST', `/v1/admin/approvals/${itemId}/reject`, {});
  const audits = (action: string) =>
    t.app.orm.em
      .fork()
      .execute(
        'select actor_id, object_id, result, detail from audit_log where action = ? order by at, id',
        [action],
      );

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({ roles: ['support', 'content'] }),
        audit,
        inboxModule(),
        rules,
        ...screen,
        till,
      ],
    });
    // Who asks and approves is still there (BC-D23): the operators active, the member signed up,
    // with a role in their account.
    const em = t.app.orm.em.fork();
    for (const op of [owner, support, other]) {
      em.create(Operator, { userId: op.id, roles: [...(op.roles ?? [])] });
    }
    em.create(User, { id: member.id, name: 'Mo', email: 'mo@example.test', emailVerified: true });
    em.create(Account, { id: ACCOUNT, displayId: 'A-TILL01', kind: 'default' });
    em.create(AccountMember, { accountId: ACCOUNT, userId: member.id, role: 'owner' });
    for (const op of [other, writer]) {
      em.create(User, {
        id: op.id,
        name: 'Op',
        email: `${op.id}@example.test`,
        emailVerified: true,
      });
    }
    await em.flush();
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await t?.close();
  });
  beforeEach(async () => {
    ran.length = 0;
    await setRules('till.refund_order', null);
    await setRules('till.close_till', null);
    await setRules('till.leave_tip', null);
  });

  it("lists each action's rules: its package's defaults until an Owner replaces them", async () => {
    const list = await send(owner, 'GET', '/v1/admin/rules');
    const refundRow = list
      .json()
      .items.find((r: { action: string }) => r.action === 'till.refund_order');
    const defaults = [{ when: [['body.amount', '>', 500]], do: 'refuse' }];
    expect(refundRow).toEqual({
      action: 'till.refund_order',
      title: 'Refund an order',
      risk: 'high',
      alwaysHuman: false,
      rules: defaults,
      defaults,
      changedAt: null,
      changedBy: null,
      // Its input's plain values; never an ID (`params.orderId`).
      fields: [{ key: 'body.amount', type: 'number' }],
    });
    // Actions only, and never the rules package's own.
    const actions = list.json().items.map((r: { action: string }) => r.action);
    expect(actions).toContain('till.close_till');
    expect(actions).not.toContain('till.count_till');
    expect(actions.some((a: string) => a.startsWith('rules.'))).toBe(false);

    const mine = [{ who: ['machines'], do: 'refuse' }];
    const set = await setRules('till.refund_order', mine);
    expect(set.json()).toMatchObject({ rules: mine, defaults, changedBy: owner.id });
    expect((await audits('rules.set_rules')).at(-1)).toEqual(
      expect.objectContaining({ actor_id: owner.id, object_id: 'till.refund_order', result: 'ok' }),
    );
    // Replaced: a person's large refund is no longer refused; a machine's small one is.
    expect((await refundAs(support, 600)).statusCode).toBe(200);
    expect((await refundAs(key, 5)).json().code).toBe('rule_refused');
    // Back to the defaults.
    expect((await setRules('till.refund_order', null)).json()).toMatchObject({
      rules: defaults,
      changedAt: null,
    });
  });

  it('refuses a call its rule refuses, at every door', async () => {
    for (const actor of [support, key]) {
      const refused = await refundAs(actor, 600);
      expect(refused.statusCode).toBe(403);
      expect(refused.json().code).toBe('rule_refused');
    }
    expect((await refundAs(support, 400)).statusCode).toBe(200);
    expect(ran).toEqual([`refund 400 as ${support.id}`]);
  });

  it("holds a person's call for an approver when an Owner's rule says so, and runs it once as who asked", async () => {
    await setRules('till.refund_order', [
      { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] },
    ]);
    expect((await refundAs(support, 50)).statusCode).toBe(200);
    const held = await refundAs(support, 150);
    expect(held.statusCode).toBe(202);
    const { itemId } = held.json().waiting;
    expect(ran).toEqual([`refund 50 as ${support.id}`]);

    // An approver role decides, in the console: not a key, not a member.
    expect((await approve(itemId, key)).statusCode).toBe(403);
    expect((await approve(itemId, member)).statusCode).toBe(403);
    const unsure: Actor = { ...other, needsTwoFactor: true };
    expect((await approve(itemId, unsure)).json().code).toBe('two_factor_required');
    expect((await approve(itemId, other)).json()).toEqual({ resolution: 'approved' });
    expect((await approve(itemId, other)).json().code).toBe('approval_closed');
    expect(ran).toEqual([`refund 50 as ${support.id}`, `refund 150 as ${support.id}`]);
    // Both names in the audit log: who asked, waiting and then running it, and who approved it.
    expect((await audits('till.refund_order')).slice(-3)).toEqual([
      expect.objectContaining({ actor_id: support.id, detail: null }),
      expect.objectContaining({ actor_id: support.id, detail: { waiting: itemId } }),
      expect.objectContaining({
        actor_id: support.id,
        detail: { approval: itemId, approvedBy: other.id },
      }),
    ]);
  });

  it('shows a rule’s approvers the calls they decide, and only those; nobody else reads or decides one', async () => {
    await setRules('till.refund_order', [
      { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] },
    ]);
    const { itemId } = (await refundAs(support, 150)).json().waiting;
    const ownersOnly = (await send(key, 'POST', '/v1/admin/till/close')).json().waiting.itemId;
    const listed = async (actor: Actor) =>
      (await send(actor, 'GET', '/v1/admin/automation/drafts'))
        .json()
        .items.map((i: { id: string }) => i.id);
    const read = (actor: Actor) => send(actor, 'GET', `/v1/admin/automation/drafts/${itemId}`);
    const me = async (actor: Actor) => (await send(actor, 'GET', '/v1/me')).json().operator;

    // Support approves this rule's calls: GET /v1/me says so (the console shows Approvals), and
    // they list and open this one, never the call waiting for an Owner alone.
    expect(await me(other)).toMatchObject({ roles: ['support'], approves: true });
    expect(await listed(other)).toContain(itemId);
    expect(await listed(other)).not.toContain(ownersOnly);
    expect((await read(other)).statusCode).toBe(200);
    expect(await listed(owner)).toEqual(expect.arrayContaining([itemId, ownersOnly]));

    // An operator the rule doesn't name: no Approvals, nothing listed, nothing to open or decide.
    expect(await me(writer)).toMatchObject({ roles: ['content'], approves: false });
    expect(await listed(writer)).toEqual([]);
    expect((await read(writer)).statusCode).toBe(403);
    expect((await approve(itemId, writer)).statusCode).toBe(403);
    // Nor anyone outside the console: a member, or a key.
    for (const actor of [member, key]) {
      expect((await send(actor, 'GET', '/v1/admin/automation/drafts')).statusCode).toBe(403);
      expect((await read(actor)).statusCode).toBe(403);
    }

    expect((await approve(itemId, other)).json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`refund 150 as ${support.id}`]);
    // Out of the later tests' way, unaudited.
    await t.app.orm.em.fork().nativeUpdate(InboxItem, { id: ownersOnly }, { status: 'resolved' });
  });

  it("runs a member's approved call as the member, for their own account", async () => {
    await setRules('till.leave_tip', [{ when: [['body.amount', '>', 10]], do: 'approve' }]);
    const held = await send(member, 'POST', '/v1/till/tip', { amount: 20 });
    expect(held.statusCode).toBe(202);
    const { itemId } = held.json().waiting;
    // The waiting call is about their account: deleting it deletes the call.
    const item = await t.app.orm.em.fork().findOneOrFail(InboxItem, { id: itemId });
    expect(item.accountId).toBe(ACCOUNT);
    expect((await approve(itemId, owner)).json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`tip 20 as ${member.id} for ${ACCOUNT}`]);
    expect((await audits('till.leave_tip')).at(-1)).toEqual(
      expect.objectContaining({
        actor_id: member.id,
        detail: { approval: itemId, approvedBy: owner.id },
      }),
    );
  });

  it('refuses to run a member’s call once they hold single rights only in its account', async () => {
    await setRules('till.leave_tip', [{ when: [['body.amount', '>', 10]], do: 'approve' }]);
    const { itemId } = (await send(member, 'POST', '/v1/till/tip', { amount: 30 })).json().waiting;
    const where = { accountId: ACCOUNT, userId: member.id };
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(AccountMember, where, { role: '' });
    try {
      const gone = await approve(itemId, owner);
      expect(gone.json().code).toBe('requester_gone');
      expect(ran).toEqual([]);
    } finally {
      await em.nativeUpdate(AccountMember, where, { role: 'owner' });
    }
    expect((await approve(itemId, owner)).json()).toEqual({ resolution: 'approved' });
  });

  it('keeps the rule that held a call, and refuses to run it once who asked is gone (BC-D23)', async () => {
    const rule = { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] };
    await setRules('till.refund_order', [rule]);
    const { itemId } = (await refundAs(support, 150)).json().waiting;
    const drafts = await send(owner, 'GET', '/v1/admin/automation/drafts');
    const row = drafts.json().items.find((d: { id: string }) => d.id === itemId);
    expect(row.heldBy).toEqual(rule);

    // Support leaves before anyone approves: the call can't run as them, and stays open.
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Operator, { userId: support.id }, { status: 'disabled' });
    const gone = await approve(itemId, owner);
    expect(gone.statusCode).toBe(409);
    expect(gone.json().code).toBe('requester_gone');
    expect(ran).toEqual([]);
    expect((await em.findOneOrFail(InboxItem, { id: itemId })).status).toBe('open');
    await em.nativeUpdate(Operator, { userId: support.id }, { status: 'active' });
    expect((await approve(itemId, owner)).json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`refund 150 as ${support.id}`]);
  });

  it("reads an Owner's rules through a short cache: an edit from elsewhere counts within seconds", async () => {
    // The defaults stand: a refund above 500 is refused, and the rules are now cached.
    expect((await refundAs(support, 600)).json().code).toBe('rule_refused');
    // Another instance lets every refund run.
    await t.app.orm.em
      .fork()
      .execute(
        'insert into rules (action, rules, changed_at, changed_by) values (?, ?::jsonb, now(), ?)',
        ['till.refund_order', JSON.stringify([{ do: 'run' }]), owner.id],
      );
    // This instance follows what it read for a few seconds, then the edit.
    expect((await refundAs(support, 600)).json().code).toBe('rule_refused');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + RULES_CACHE_MS + 1);
    expect((await refundAs(support, 600)).statusCode).toBe(200);
    vi.restoreAllMocks();
    expect(ran).toEqual([`refund 600 as ${support.id}`]);
  });

  it('lets an approver edit a draft, and closes a rejected one without running it', async () => {
    await setRules('till.refund_order', [{ who: ['agents'], do: 'approve', edit: true }]);
    const ctx = t.app.ctx({ actor: agent });
    const call = {
      action: 'till.refund_order',
      mark: refund.action,
      input: { params: {}, query: {}, body: {} },
    };
    expect(await ruleFor(ctx, call, 'agents')).toEqual({
      do: 'approve',
      approvers: ['owner'],
      edit: true,
    });
    const asked = await refundAs(agent, 80);
    const { itemId } = asked.json().waiting;
    const edited = await approve(itemId, owner, { body: { amount: 60 } });
    expect(edited.json()).toEqual({ resolution: 'edited' });
    expect(ran).toEqual([`refund 60 as ${agent.id}`]);

    // Without edit, the body runs as asked.
    await setRules('till.refund_order', [{ who: ['agents'], do: 'approve' }]);
    const plain = (await refundAs(agent, 70)).json().waiting.itemId;
    expect((await approve(plain, owner, { body: { amount: 1 } })).json().code).toBe(
      'approval_not_editable',
    );
    const rejected = await reject(plain, owner);
    expect(rejected.json()).toEqual({ resolution: 'rejected' });
    expect((await reject(plain, owner)).json().code).toBe('approval_closed');
    expect(ran).toHaveLength(1);
    expect(await audits('rules.reject_call')).toEqual([
      expect.objectContaining({
        actor_id: owner.id,
        object_id: plain,
        detail: { action: 'till.refund_order', requestedBy: { kind: 'agent', id: agent.id } },
      }),
    ]);
  });

  it('never runs an always-human action for a machine or an agent, whatever the rules say', async () => {
    await setRules('till.close_till', [{ do: 'run' }]);
    for (const actor of [key, agent]) {
      const held = await send(actor, 'POST', '/v1/admin/till/close', {});
      expect(held.statusCode).toBe(202);
    }
    expect(ran).toEqual([]);
    // A person runs it.
    expect((await send(support, 'POST', '/v1/admin/till/close', {})).statusCode).toBe(200);
    expect(ran).toEqual([`close as ${support.id}`]);
  });

  it("refuses rules for its own actions, or an action that isn't one", async () => {
    expect((await setRules('rules.set_rules', [{ do: 'refuse' }])).statusCode).toBe(400);
    expect((await setRules('till.count_till', [{ do: 'refuse' }])).statusCode).toBe(404);
    expect((await setRules('till.nothing', [])).statusCode).toBe(404);
    expect(
      (await setRules('till.refund_order', [{ do: 'run', approvers: ['owner'] }])).statusCode,
    ).toBe(400);
    expect((await setRules('till.refund_order', [], support)).statusCode).toBe(403);
    // A call nobody signed in to make can't wait for a person.
    const anonymous = t.app.ctx({ actor: null });
    const input = { params: {}, query: {}, body: {} };
    await expect(
      requestApproval(anonymous, { action: 'till.refund_order', input }),
    ).rejects.toThrow('rule_refused');
  });
});

describe('with no screen to approve them (no `automation`)', () => {
  let bare: TestApp;
  const send = (actor: Actor, url: string, payload: object = {}) =>
    bare.server.inject({ method: 'POST', url, headers: actAs(actor), payload });
  const refund = (actor: Actor, amount: number) =>
    send(actor, `/v1/admin/orders/${ORDER}/refund`, { amount });

  beforeAll(async () => {
    bare = await createTestApp({
      modules: [identityModule({ roles: ['support'] }), audit, inboxModule(), rules, till],
    });
  });
  afterAll(async () => {
    await bare?.close();
  });

  it('refuses a call that would wait, saying no one can approve it yet; what runs still runs', async () => {
    ran.length = 0;
    const noApprover = {
      code: 'rule_refused',
      messageKey: 'rules.errors.noApprover',
      message: expect.stringContaining('no one can approve it here yet'),
    };
    // A machine's and an agent's call wait by default; an always-human one whatever its rules say.
    for (const res of [
      await refund(key, 80),
      await refund(agent, 80),
      await send(key, '/v1/admin/till/close'),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject(noApprover);
    }
    // A person's call an Owner's rule holds is refused alike.
    const holdTips = [{ when: [['body.amount', '>', 10]], do: 'approve' }];
    const set = await bare.server.inject({
      method: 'PUT',
      url: '/v1/admin/rules/till.leave_tip',
      headers: actAs(owner),
      payload: { rules: holdTips },
    });
    expect(set.statusCode).toBe(200);
    expect((await send(member, '/v1/till/tip', { amount: 20 })).json()).toMatchObject(noApprover);
    expect(await bare.app.orm.em.fork().count(InboxItem, {})).toBe(0);
    // A rule that runs a call, and a person's call with no rule, run as before.
    expect((await refund(support, 80)).statusCode).toBe(200);
    expect((await send(member, '/v1/till/tip', { amount: 5 })).statusCode).toBe(200);
    expect(ran).toEqual([`refund 80 as ${support.id}`, `tip 5 as ${member.id} for ${ACCOUNT}`]);
  });
});

describe('default rules at start', () => {
  const start = (...modules: ReturnType<typeof defineModule>[]) =>
    createApp({
      product: {
        name: 'test',
        buffcore: '0.6.0',
        platforms: ['web'],
        locales: ['en'],
        features: [],
      } as never,
      env: testEnv(),
      modules: [identityModule(), audit, inboxModule(), rules, ...modules],
    });
  const giving = (key: string, rule: object) =>
    defineModule({
      key,
      description: 'Gives defaults.',
      contributes: [defaultRules.add(rule as never)],
    });

  it("refuses a package's defaults for the rules package's own actions, a rule that isn't one, or one action's defaults twice", async () => {
    await expect(start(giving('a', { action: 'rules.set_rules', do: 'refuse' }))).rejects.toThrow(
      "the rules package's own actions take no rules",
    );
    await expect(start(giving('a', { action: 'a.b', do: 'maybe' }))).rejects.toThrow(
      'a rule for "a.b" isn\'t one',
    );
    await expect(
      start(
        giving('a', { action: 'x.y', do: 'run' }),
        giving('b', { action: 'x.y', do: 'refuse' }),
      ),
    ).rejects.toThrow('"x.y" in "rules.defaults" is added by "a" and "b"');
  });
});
