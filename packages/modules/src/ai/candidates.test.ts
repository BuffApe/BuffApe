import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AiConfig, type Candidate, type ProfileSpec, profileProblems } from './config.ts';
import { AiCall } from './entities.ts';
import { aiModule, run } from './manifest.ts';
import { MODELS } from './models.ts';

// A profile's candidates: reviewed as a whole at publish, a call skips one that can't run here, and
// a row's cost comes from the model catalog when the product sets no price.

const say = (key: string) =>
  ({
    key,
    class: 'authoring',
    kind: 'call',
    instructions: { v1: 'Say something short.' },
  }) as const;

const demo = defineModule({
  key: 'demo',
  description: 'A product module with one purpose per candidate rule.',
  purposes: ['demo.priced', 'demo.listed', 'demo.mixed', 'demo.uncleared', 'demo.pair'].map(say),
});

const claude = (model: string): Candidate => ({ provider: 'anthropic', model });
const gpt = (model: string): Candidate => ({ provider: 'openai', model });

const profile = (candidates: ProfileSpec['candidates']): ProfileSpec => ({
  runtime: 'direct',
  candidates,
  instructions: 'v1',
  limits: { maxOutputTokens: 100, timeoutMs: 4000 },
});

const usage = { inputTokens: 100, outputTokens: 20 };

const config: AiConfig = {
  // Only Anthropic is cleared for the class.
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    'demo.priced': profile([claude('claude-sonnet-5-5')]),
    'demo.listed': profile([claude('claude-opus-5-5')]),
    // The uncleared candidate comes first.
    'demo.mixed': profile([gpt('gpt-6-luna'), claude('claude-sonnet-5-5')]),
    'demo.uncleared': profile([gpt('gpt-6-luna')]),
    'demo.pair': profile([claude('claude-sonnet-5-5'), claude('claude-opus-5-5')]),
  },
  // The product's own price wins over the catalog's.
  prices: { 'claude-opus-5-5': { input: 1, output: 1 } },
  fixtures: {
    'demo.priced': [{ output: 'Priced.', usage }],
    'demo.listed': [{ output: 'Listed.', usage }],
    'demo.mixed': [
      { model: 'gpt-6-luna', output: 'From OpenAI.', usage },
      { output: 'Mixed.', usage },
    ],
    'demo.uncleared': [{ output: 'From OpenAI.', usage }],
    'demo.pair': [{ output: 'Paired.', usage }],
  },
};

describe('ai candidates', () => {
  let t: TestApp;
  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AiCall, { id });

  beforeAll(async () => {
    t = await createTestApp({ modules: [aiModule(config), demo] });
  });
  afterAll(async () => t?.close());

  it('costs a call at the catalog price when the product sets none, else at its own', async () => {
    const sonnet = MODELS.find((m) => m.model === 'claude-sonnet-5-5')?.prices;
    expect(sonnet).toEqual({ input: 2, output: 10 });
    const priced = await run(t.app.ctx(), { purpose: 'demo.priced', input: {} });
    expect(Number((await row(priced.callId)).costMicroUsd)).toBe(100 * 2 + 20 * 10);
    const listed = await run(t.app.ctx(), { purpose: 'demo.listed', input: {} });
    expect(Number((await row(listed.callId)).costMicroUsd)).toBe(100 * 1 + 20 * 1);
  });

  it('refuses to publish a profile with an uncleared candidate; a call never runs one', async () => {
    const purpose = say('demo.mixed');
    expect(profileProblems(t.app, config, purpose, profile([claude('claude-sonnet-5-5')]))).toEqual(
      [],
    );
    expect(
      profileProblems(t.app, config, purpose, profile([gpt('x-1'), claude('claude-sonnet-5-5')])),
    ).toEqual(['openai is not cleared for the "authoring" class']);
    const ctx = t.app.ctx();
    // Listed first, with an answer of its own: the call skips it and runs the cleared one.
    const mixed = await run(ctx, { purpose: 'demo.mixed', input: {} });
    expect(mixed).toMatchObject({ output: 'Mixed.', status: 'ok' });
    await expect(run(ctx, { purpose: 'demo.uncleared', input: {} })).rejects.toThrow(
      'demo.uncleared: refused (openai is not cleared for the "authoring" class)',
    );
    const rows = await t.app.orm.em
      .fork()
      .find(AiCall, { requestId: ctx.requestId }, { orderBy: { id: 'asc' } });
    // No model ran for the refused call: its row names its first candidate.
    expect(rows.map((r) => [r.provider, r.model, r.status, r.output])).toEqual([
      ['anthropic', 'claude-sonnet-5-5', 'ok', 'Mixed.'],
      ['openai', 'gpt-6-luna', 'refused', null],
    ]);
  });

  it('refuses no candidates or more than three, and takes each way of choosing', () => {
    const purpose = say('demo.pair');
    const four = [1, 2, 3, 4].map((n) => claude(`claude-${n}`));
    const tooMany = profile(four as unknown as ProfileSpec['candidates']);
    const none = profile([] as unknown as ProfileSpec['candidates']);
    expect(profileProblems(t.app, config, purpose, tooMany)).toEqual([
      'list one to 3 candidate models',
    ]);
    expect(profileProblems(t.app, config, purpose, none)).toEqual([
      'list one to 3 candidate models',
    ]);
    for (const choose of ['listed', 'cheapest', 'fastest'] as const) {
      const spec = { ...profile([claude('claude-sonnet-5-5')]), choose };
      expect(profileProblems(t.app, config, purpose, spec)).toEqual([]);
    }
  });

  it('runs the first listed candidate when it answers, with one row', async () => {
    const ctx = t.app.ctx();
    const result = await run(ctx, { purpose: 'demo.pair', input: {} });
    expect(result).toMatchObject({ output: 'Paired.', status: 'ok' });
    const rows = await t.app.orm.em.fork().find(AiCall, { requestId: ctx.requestId });
    expect(rows.map((r) => [r.provider, r.model, r.status])).toEqual([
      ['anthropic', 'claude-sonnet-5-5', 'ok'],
    ]);
  });
});
