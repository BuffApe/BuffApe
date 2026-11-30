import { type AssistantAsk, askAssistant } from '@buffcore/contracts/automation';
import { marksFor, uuidv7 } from '@buffcore/db';
import { type Actor, reachableRoutes, runAction } from '@buffcore/server';
import { actAs, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AiCall } from '../ai/entities.ts';
import { closeAuth } from '../identity/auth.ts';
import { Operator, User } from '../identity/entities.ts';
import { RETENTION_DEFAULTS } from '../privacy/config.ts';
import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
} from '../privacy/index.ts';
import { AssistantAskEntity } from './entity.ts';
import migration from './migrations/0001-asks.ts';
import plansMigration from './migrations/0002-plans.ts';
import {
  assistantApp,
  output,
  owner,
  readContent,
  readHealth,
  support,
  write,
} from './test/app.ts';
import { assistantTools } from './tools.ts';

// Record the actual model request, including later steps' tool results, before log redaction.
const recorded = vi.hoisted(() => [] as unknown[]);
vi.mock('../ai/fixture-model.ts', async (original) => {
  const actual = await original<typeof import('../ai/fixture-model.ts')>();
  return {
    ...actual,
    fixtureModel: (...args: Parameters<typeof actual.fixtureModel>) => {
      const model = actual.fixtureModel(...args);
      const stream = model.doStream.bind(model);
      model.doStream = (options) => {
        recorded.push(options);
        return stream(options);
      };
      return model;
    },
  };
});

describe('the operator assistant', () => {
  let t: TestApp;
  const ask = async (question: string, actor = support) => {
    const response = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/assistant/asks',
      headers: actAs(actor),
      payload: { question },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<AssistantAsk>();
  };
  const get = (id: string, actor = support) =>
    t.server.inject({
      method: 'GET',
      url: `/v1/admin/assistant/asks/${id}`,
      headers: actAs(actor),
    });
  beforeAll(async () => {
    t = await assistantApp([
      {
        when: { question: 'Read' },
        output,
        toolCalls: [
          { tool: 'library_public', input: {} },
          { tool: 'library_audited', input: {} },
          { tool: 'connect_describe_product', input: {} },
        ],
      },
      {
        when: { question: 'Probe health' },
        output,
        toolCalls: [{ tool: 'library_health', input: {} }],
      },
      {
        when: { question: 'Probe content' },
        output,
        toolCalls: [{ tool: 'library_content', input: {} }],
      },
      {
        when: { question: 'Draft' },
        output: {
          text: 'A draft only.',
          plan: {
            title: 'Draft',
            steps: [
              ['library.send', { body: { text: 'Hello' } }],
              ['library.owner_send', { body: { text: 'Hello' } }],
              ['library.send', { body: { text: 123 } }],
              ['library.closed_send', { body: { text: 'Hello' } }],
              ['library.health_send', { body: { text: 'Hello' } }],
              ['library.public', {}],
              ['library.content_send', { body: { text: 'Hello' } }],
            ].map(([actionKey, input]) => ({
              actionKey,
              input,
              summary: 'Drafted step',
              when: { kind: 'now' },
            })),
          },
        },
      },
      {
        when: { question: 'Write' },
        output,
        toolCalls: [{ tool: 'library_send', input: { body: { text: 'Never send' } } }],
      },
    ]);
  });
  afterAll(async () => {
    if (t) {
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('offers exactly reachable AI reads, with fewer tools for fewer roles', () => {
    const expected = (actor: Actor) =>
      reachableRoutes(t.app, actor)
        .filter(
          ({ route }) =>
            route.method === 'GET' &&
            !route.action &&
            route.mcp &&
            (route.carries ?? []).every(
              (kind) =>
                ['content'].includes(kind) &&
                (t.app.product.connect?.allowOut ?? []).includes(kind),
            ),
        )
        .map(({ module, route }) => `${module}_${route.name}`);
    const tools = (actor: Actor) => Object.keys(assistantTools(t.app.ctx({ actor }), []));
    expect(tools(support)).toEqual(expected(support));
    expect(tools(owner)).toEqual(expected(owner));
    expect(tools(support)).not.toContain('library_owner');
    expect(tools(owner)).toContain('library_owner');
    for (const forbidden of ['library_closed', 'library_send', 'library_health'])
      expect(tools(owner)).not.toContain(forbidden);
  });

  it('queues only after commit, reads as the asker, records real reads and its AI call', async () => {
    recorded.length = 0;
    const made = await ask('Read');
    expect(made).toMatchObject({ state: 'asking', answer: null, callId: null });
    expect(
      (await queuedJobs(t.app)).some(
        (job) => job.payload && (job.payload as { askId: string }).askId === made.id,
      ),
    ).toBe(true);
    await drainJobs(t.app);
    const answered = (await get(made.id)).json<AssistantAsk>();
    expect(answered).toMatchObject({
      state: 'answered',
      answer: {
        text: output.text,
        reads: [
          { actionKey: 'library.public', state: 'done' },
          { actionKey: 'library.audited', state: 'done' },
          { actionKey: 'connect.describe_product', discovery: { channels: expect.any(Array) } },
        ],
      },
    });
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: answered.callId ?? '' });
    expect(call).toMatchObject({ purpose: 'assistant.ask', refs: { ask: made.id }, status: 'ok' });
    const audit = await t.app.orm.em
      .fork()
      .execute('select actor_kind, actor_id, screen from audit_log where action = ?', [
        'library.audited',
      ]);
    expect(audit).toContainEqual({
      actor_kind: 'operator',
      actor_id: support.id,
      screen: 'assistant.ask',
    });
    const modelTools = (recorded[0] as { tools: { name: string }[] }).tools.map(
      (tool) => tool.name,
    );
    expect(modelTools).toEqual(Object.keys(assistantTools(t.app.ctx({ actor: support }), [])));
    const opened = await t.server.inject({
      method: 'GET',
      url: `/v1/admin/ai/calls/${answered.callId}`,
      headers: actAs(owner),
    });
    expect(opened.json().audited).toBe(true);
    expect(
      await t.app.orm.em
        .fork()
        .execute('select actor_id from audit_log where action = ? and object_id = ?', [
          'ai.get_call',
          answered.callId,
        ]),
    ).toEqual([{ actor_id: owner.id }]);
  });

  it('keeps a received kind out of tools and model input when allowOut excludes it', async () => {
    recorded.length = 0;
    const made = await ask('Probe content');
    await drainJobs(t.app);
    expect((await get(made.id)).json().state).toBe('answered');
    expect(Object.keys(assistantTools(t.app.ctx({ actor: owner }), []))).not.toContain(
      'library_content',
    );
    expect(readContent).not.toHaveBeenCalled();
    expect(JSON.stringify(recorded)).not.toContain('CONTENT_VALUE_KEPT_OUT');
    expect(
      (recorded as { tools?: { name: string }[] }[]).every(
        (request) => !request.tools?.some((tool) => tool.name === 'library_content'),
      ),
    ).toBe(true);
  });

  it('never gives a refused data value to the model, even if it asks for that tool', async () => {
    recorded.length = 0;
    const made = await ask('Probe health');
    await drainJobs(t.app);
    expect((await get(made.id)).json().state).toBe('answered');
    expect(readHealth).not.toHaveBeenCalled();
    expect(JSON.stringify(recorded)).not.toContain('HEALTH_VALUE_KEPT_OUT');
    expect(recorded.length).toBeGreaterThan(1);
    const requests = recorded as { tools?: { name: string }[] }[];
    expect(requests.every((r) => !r.tools?.some((tool) => tool.name === 'library_health'))).toBe(
      true,
    );
  });

  it('rolls back the ask and its queued job together', async () => {
    const ctx = t.app.ctx({ actor: support });
    const before = await queuedJobs(t.app);
    await expect(
      ctx.em.transactional(async (em) => {
        await runAction({ ...ctx, em }, askAssistant, { body: { question: 'Rolled back' } });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await queuedJobs(t.app)).toEqual(before);
    expect(await ctx.em.count(AssistantAskEntity, { askText: 'Rolled back' })).toBe(0);
  });

  it('keeps unreachable, invalid, closed and data-refused steps with reasons; no action runs', async () => {
    const made = await ask('Draft');
    await drainJobs(t.app);
    const answer = (await get(made.id)).json<AssistantAsk>().answer;
    expect(answer?.plan?.steps.map((step) => [step.state, step.reason])).toEqual([
      ['proposed', null],
      ['refused', 'unreachable'],
      ['refused', 'bad_input'],
      ['refused', 'closed'],
      ['refused', 'carries'],
      ['refused', 'not_action'],
      ['refused', 'carries'],
    ]);
    expect(answer?.plan?.steps[2]?.refusal).toEqual({ field: 'body.text', reason: 'bad_input' });
    const probe = await ask('Write');
    await drainJobs(t.app);
    expect((await get(probe.id)).json().state).toBe('answered');
    expect(write).not.toHaveBeenCalled();
  });

  it('only the asker reads an ask; members, agents and outside clients cannot ask', async () => {
    const made = await ask('Private');
    expect((await get(made.id, owner)).statusCode).toBe(404);
    for (const actor of [
      { kind: 'member', id: uuidv7() },
      { kind: 'agent', id: 'other' },
      { ...support, via: 'mcp', credentialId: uuidv7() },
    ] as Actor[]) {
      const response = await t.server.inject({
        method: 'POST',
        url: '/v1/admin/assistant/asks',
        headers: actAs(actor),
        payload: { question: 'Private' },
      });
      expect(response.statusCode).toBe(403);
    }
    await drainJobs(t.app);
  });

  it('rejects empty and overlong questions and returns the actual purpose data class', async () => {
    for (const question of ['  ', 'x'.repeat(2001)]) {
      const response = await t.server.inject({
        method: 'POST',
        url: '/v1/admin/assistant/asks',
        headers: actAs(support),
        payload: { question },
      });
      expect(response.statusCode).toBe(400);
    }
    const response = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/assistant/purpose',
      headers: actAs(support),
    });
    expect(response.json()).toEqual({ key: 'assistant.ask', receives: ['content'] });
  });

  it('fails an ask when the operator loses roles before the job; makes no model call', async () => {
    const made = await ask('Lost role');
    await t.app.orm.em.fork().nativeUpdate(Operator, { userId: support.id }, { roles: [] });
    await drainJobs(t.app);
    expect((await get(made.id)).json()).toMatchObject({
      state: 'failed',
      failure: 'asker_gone',
      callId: null,
    });
    await t.app.orm.em
      .fork()
      .nativeUpdate(Operator, { userId: support.id }, { roles: ['support'] });
  });

  it('refuses both ask doors while the operator needs two-factor setup', async () => {
    const made = await ask('Two-factor');
    const headers = actAs({ ...support, needsTwoFactor: true });
    for (const request of [
      {
        method: 'POST' as const,
        url: '/v1/admin/assistant/asks',
        payload: { question: 'Two-factor' },
      },
      { method: 'GET' as const, url: `/v1/admin/assistant/asks/${made.id}` },
    ])
      expect((await t.server.inject({ ...request, headers })).statusCode).toBe(403);
    await drainJobs(t.app);
  });

  it('fails after losing one role of several, but retains access to an already answered ask', async () => {
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Operator, { userId: support.id }, { roles: ['owner', 'support'] });
    const both = { ...support, roles: ['owner', 'support'] };
    const answered = await ask('Read', both);
    await drainJobs(t.app);
    const pending = await ask('Lost one role', both);
    await em.nativeUpdate(Operator, { userId: support.id }, { roles: ['support'] });
    await drainJobs(t.app);
    expect((await get(pending.id)).json()).toMatchObject({
      state: 'failed',
      failure: 'asker_gone',
      callId: null,
    });
    expect((await get(answered.id)).json()).toMatchObject({
      state: 'answered',
      answer: { text: output.text },
    });
  });

  it('fails when two-step sign-in or active operator status is lost', async () => {
    for (const kind of ['twoStep', 'status']) {
      const made = await ask(`Lost ${kind}`);
      const em = t.app.orm.em.fork();
      if (kind === 'twoStep')
        await em.nativeUpdate(User, { id: support.id }, { twoFactorEnabled: false });
      else await em.nativeUpdate(Operator, { userId: support.id }, { status: 'disabled' });
      await drainJobs(t.app);
      expect((await get(made.id)).json()).toMatchObject({ state: 'failed', failure: 'asker_gone' });
      await em.nativeUpdate(User, { id: support.id }, { twoFactorEnabled: true });
      await em.nativeUpdate(Operator, { userId: support.id }, { status: 'active' });
    }
  });

  it('marks AI unavailable as failed and retains the failed call ID', async () => {
    const made = await ask('Missing fixture');
    await drainJobs(t.app);
    const failed = (await get(made.id)).json<AssistantAsk>();
    expect(failed).toMatchObject({ state: 'failed', failure: 'ai_unavailable', answer: null });
    expect(failed.callId).toBeTruthy();
  });

  it('exports and deletes asks through privacy hooks, and expires them after 30 days', async () => {
    const em = t.app.orm.em.fork();
    const made = await ask('Privacy');
    await em.nativeUpdate(
      AssistantAskEntity,
      { id: made.id },
      {
        askAnswer: {
          text: 'PRIVATE ANSWER',
          reads: [
            {
              actionKey: 'connect.describe_product',
              description: 'Private read',
              input: {},
              state: 'done',
              reason: null,
              discovery: { private: 'PRIVATE DISCOVERY' },
            },
          ],
          plan: null,
        },
      },
    );
    const account = { accountId: uuidv7(), userIds: [support.id], subjects: {} };
    const exported = await onExportAccount.call(t.app, t.app.ctx({ actor: support }), account);
    expect(JSON.stringify(exported)).toContain(made.id);
    const part = exported.find((p) => p.json?.['assistant/asks.json'])?.json?.[
      'assistant/asks.json'
    ];
    expect(part).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: made.id, question: 'Privacy', state: 'asking' }),
      ]),
    );
    for (const row of part as Record<string, unknown>[])
      expect(Object.keys(row).sort()).toEqual([
        'answeredAt',
        'createdAt',
        'id',
        'question',
        'state',
      ]);
    expect(JSON.stringify(exported)).not.toMatch(
      /PRIVATE ANSWER|PRIVATE DISCOVERY|askAnswer|discovery/,
    );
    expect(
      JSON.stringify(await onExportAccount.call(t.app, t.app.ctx({ actor: owner }), account)),
    ).not.toContain(made.id);
    await em.nativeUpdate(
      AssistantAskEntity,
      { id: made.id },
      { createdAt: new Date(Date.now() - 31 * 86400000) },
    );
    await onRetention.call(t.app, t.app.ctx(), RETENTION_DEFAULTS);
    expect(await em.count(AssistantAskEntity, { id: made.id })).toBe(0);
    const second = await ask('Delete');
    await onDeleteSubject.call(t.app, t.app.ctx(), {
      type: 'operator',
      id: support.id,
      accountId: account.accountId,
      anonymousId: uuidv7(),
    });
    expect(await em.count(AssistantAskEntity, { id: second.id })).toBe(0);
    const third = await ask('Delete account');
    await onDeleteAccount.call(t.app, t.app.ctx(), { ...account, anonymousId: uuidv7() });
    expect(await em.count(AssistantAskEntity, { id: third.id })).toBe(0);
    expect(marksFor('AssistantAskEntity')).toEqual({
      askText: 'content',
      askAnswer: 'content',
      askPlan: 'content',
    });
    await drainJobs(t.app);
  });

  it('round-trips the asks migration', async () => {
    const em = t.app.orm.em.fork();
    await em.execute(migration.down);
    for (const statement of migration.up.split(';').filter((s) => s.trim()))
      await em.execute(statement);
    await em.execute(plansMigration.up);
    const made = await ask('After round trip');
    expect(made.state).toBe('asking');
    await drainJobs(t.app);
  });
});

it('the assistant feature is off by default, with no routes, table or jobs', async () => {
  const t = await assistantApp([], false);
  try {
    for (const request of [
      { method: 'POST' as const, url: '/v1/admin/assistant/asks', payload: { question: 'Hello' } },
      { method: 'GET' as const, url: `/v1/admin/assistant/asks/${uuidv7()}` },
      { method: 'GET' as const, url: '/v1/admin/assistant/purpose' },
    ]) {
      const response = await t.server.inject({ ...request, headers: actAs(support) });
      expect(response.statusCode, response.body).toBe(404);
    }
    expect(
      t.app.modules.flatMap((m) => m.purposes ?? []).some((p) => p.key === 'assistant.ask'),
    ).toBe(false);
    expect(await queuedJobs(t.app)).toEqual([]);
    expect(t.app.modules.some((m) => m.key === 'assistant')).toBe(false);
    expect(
      await t.app.orm.em.fork().execute("select to_regclass('assistant_asks') as table_name"),
    ).toEqual([{ table_name: null }]);
  } finally {
    await closeAuth(t.app);
    await t.close();
  }
});
