import { describe, expect, it } from 'vitest';
import {
  AGENT_IDS,
  AUTONOMY,
  agentsFileSchema,
  foundAgentSchema,
  LEVELS,
  limitedLevel,
  WORK,
} from './workbench-agents.ts';

describe('workbench agent contracts', () => {
  it.each(['auto', 'sonnet-5-5', 'openai/gpt-6.1:sol', 'model_1.2', 'a'.repeat(80)])(
    'keeps a per-work model %s',
    (model) => {
      const file = { default: 'claude', model: { coding: model }, effort: { coding: 'high' } };
      expect(agentsFileSchema.parse(file)).toMatchObject(file);
    },
  );

  it.each(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])(
    'keeps a per-work effort %s',
    (effort) => {
      expect(
        agentsFileSchema.parse({ default: 'codex', effort: { coding: effort } }),
      ).toHaveProperty('effort.coding', effort);
    },
  );

  it.each([
    'two words',
    '"quoted"',
    "'quoted'",
    'a'.repeat(81),
    '',
    '--model',
    'a;pwd',
    'a\n',
    '$(pwd)',
    'a`b',
    'a%PATH%',
  ])('refuses an unsafe model %j', (model) => {
    expect(
      agentsFileSchema.safeParse({ default: 'claude', model: { coding: model } }).success,
    ).toBe(false);
  });

  it.each([
    { effort: { coding: 'unknown' } },
    { model: { loop: 'sonnet' } },
    { effort: { loop: 'high' } },
  ])('refuses invalid overrides %j', (overrides) => {
    expect(agentsFileSchema.safeParse({ default: 'claude', ...overrides }).success).toBe(false);
  });

  it('defaults assignments and the level', () => {
    expect(agentsFileSchema.parse({ default: 'claude' })).toEqual({
      default: 'claude',
      work: {},
      level: 'guide',
    });
  });

  it('has one autonomy order, and a pending draft only ever lowers the level in effect', () => {
    expect(AUTONOMY).toEqual(['lead', 'guide', 'review', 'auto']);
    expect([...AUTONOMY].sort()).toEqual([...LEVELS].sort());
    expect(limitedLevel('guide', 'review')).toBe('guide');
    expect(limitedLevel('review', 'guide')).toBe('guide');
    expect(limitedLevel('auto', 'lead')).toBe('lead');
    expect(limitedLevel('lead', 'auto')).toBe('lead');
    expect(limitedLevel('review', 'review')).toBe('review');
  });

  it.each(AGENT_IDS)('accepts the agent %s for defaults and assignments', (agent) => {
    for (const level of LEVELS) {
      const file = {
        default: agent,
        level,
        work: Object.fromEntries(WORK.map((work) => [work, agent])),
      };
      expect(agentsFileSchema.parse(file)).toEqual(file);
    }
  });

  it.each([
    { default: 'unknown' },
    { default: 'claude', work: { coding: 'unknown' } },
    { default: 'claude', work: { unknown: 'codex' } },
    { default: 'claude', level: 'unknown' },
    {},
  ])('refuses an invalid file: %j', (file) => {
    expect(agentsFileSchema.safeParse(file).success).toBe(false);
  });

  it('validates all discovery states and an optional version', () => {
    for (const state of ['ready', 'signin', 'missing', 'soon', 'setup']) {
      expect(foundAgentSchema.parse({ id: 'codex', state, version: '1.0.0' })).toEqual({
        id: 'codex',
        state,
        version: '1.0.0',
      });
      expect(foundAgentSchema.parse({ id: 'codex', state })).toEqual({ id: 'codex', state });
    }
    expect(foundAgentSchema.safeParse({ id: 'unknown', state: 'ready' }).success).toBe(false);
    expect(foundAgentSchema.safeParse({ id: 'codex', state: 'unknown' }).success).toBe(false);
  });
});
