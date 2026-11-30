import type { App } from '@buffcore/server';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AiUnavailable } from '../ai/call.ts';
import { AiCall } from '../ai/entities.ts';
import { aiModule, run } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import ops from './manifest.ts';
import { declaredSwitches, isOff, SWITCH_CACHE_MS } from './switches.ts';

const OWNER_ID = '01928c6e-0000-7000-8000-00000000000a';

/** A product module with two purposes and a switch of its own. */
const demo = defineModule({
  key: 'demo',
  description: 'A product module with AI purposes and a switch of its own.',
  purposes: [
    {
      key: 'demo.greet',
      class: 'authoring',
      kind: 'call',
      description: 'Greets the reader',
      instructions: { v1: 'Greet the reader.' },
      fallback: () => 'Hello.',
    },
    { key: 'demo.bare', class: 'authoring', kind: 'call', instructions: { v1: 'x' } },
  ],
  switches: { 'demo.exports': { description: 'Data exports' } },
});

const profile = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000 },
} as const;

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'demo.greet': profile, 'demo.bare': profile },
  fixtures: { 'demo.greet': [{ output: 'Hi there!' }], 'demo.bare': [{ output: 'bare' }] },
});

const as = (roles: string[]) => actAs({ kind: 'operator', id: OWNER_ID, roles });
const owner = as(['owner']);

describe('kill switches', () => {
  let t: TestApp;
  const flip = (key: string, to: 'off' | 'on', headers = owner) =>
    t.server.inject({ method: 'POST', url: `/v1/admin/ops/switches/${key}/${to}`, headers });

  beforeAll(async () => {
    t = await createTestApp({ modules: [audit, ops, ai, demo] });
  });
  afterAll(async () => t?.close());

  it('lists one switch per purpose and each one a module names, all on until changed', async () => {
    const res = await t.server.inject({ url: '/v1/admin/ops/switches', headers: owner });
    expect(res.json().items).toEqual([
      expect.objectContaining({ key: 'apps', kind: 'module', off: false }),
      {
        key: 'demo.greet',
        kind: 'purpose',
        description: 'Greets the reader',
        off: false,
        changedAt: null,
        changedBy: null,
      },
      expect.objectContaining({ key: 'demo.bare', kind: 'purpose', description: '', off: false }),
      expect.objectContaining({ key: 'demo.exports', kind: 'module', description: 'Data exports' }),
    ]);
  });

  it('sends a purpose to its fallback while it is off, and the audit names who switched it', async () => {
    const ctx = t.app.ctx();
    expect(await run(ctx, { purpose: 'demo.greet', input: {} })).toMatchObject({
      output: 'Hi there!',
      status: 'ok',
    });

    const off = await flip('demo.greet', 'off');
    expect(off.json()).toMatchObject({ key: 'demo.greet', off: true, changedBy: OWNER_ID });
    const killed = await run(ctx, { purpose: 'demo.greet', input: {} });
    expect(killed).toMatchObject({ output: 'Hello.', status: 'killed', fallbackUsed: true });
    const call = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: killed.callId });
    expect(call).toMatchObject({ status: 'killed', fallbackUsed: true, tokensIn: 0 });

    const [row] = await t.app.orm.em
      .fork()
      .execute(
        "select actor_id, object_type, object_id, result from audit_log where action = 'ops.switch_off'",
      );
    expect(row).toEqual({
      actor_id: OWNER_ID,
      object_type: 'switch',
      object_id: 'demo.greet',
      result: 'ok',
    });

    expect((await flip('demo.greet', 'on')).json()).toMatchObject({ off: false });
    expect((await run(ctx, { purpose: 'demo.greet', input: {} })).status).toBe('ok');
  });

  it('throws for a switched-off purpose with no fallback', async () => {
    await flip('demo.bare', 'off');
    await expect(run(t.app.ctx(), { purpose: 'demo.bare', input: {} })).rejects.toThrow(
      AiUnavailable,
    );
    await flip('demo.bare', 'on');
  });

  it('is for the Owner only, and only for declared switches', async () => {
    expect((await flip('demo.greet', 'off', as(['support']))).statusCode).toBe(403);
    expect((await flip('nope.nope', 'off')).statusCode).toBe(404);
    expect(await isOff(t.app.ctx(), 'demo.greet')).toBe(false);
  });

  it('reads through a cache of a few seconds, and refuses an undeclared key', async () => {
    const ctx = t.app.ctx();
    expect(await isOff(ctx, 'demo.exports')).toBe(false);
    // Another instance switches it off: this one sees it once its cache is older than the limit.
    await t.app.orm.em
      .fork()
      .execute(
        "insert into ops_switches (key, off, changed_at, changed_by) values ('demo.exports', true, now(), 'elsewhere')",
      );
    expect(await isOff(ctx, 'demo.exports')).toBe(false);
    const later = Date.now() + SWITCH_CACHE_MS + 1;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    try {
      expect(await isOff(ctx, 'demo.exports')).toBe(true);
    } finally {
      clock.mockRestore();
    }
    await expect(isOff(ctx, 'demo.typo')).rejects.toThrow(/Undeclared kill switch "demo.typo"/);
  });

  it('refuses a key declared twice', () => {
    const twice = { modules: [demo, { ...demo, key: 'again' }] } as unknown as App;
    expect(() => declaredSwitches(twice)).toThrow(/"demo.greet" is declared twice/);
  });
});
