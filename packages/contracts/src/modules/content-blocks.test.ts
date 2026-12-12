import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkBody, issuePaths, upgradeBlock } from './content-block-upgrade.ts';
import type { BlockDefinition, BlockDefinitions } from './content-blocks.ts';
import { Body } from './content-blocks.ts';

// A hero block at v3: v1 had `heading`, v2 renamed it `title`, v3 added `align`.
const hero: BlockDefinition = {
  type: 'hero',
  version: 3,
  settings: z.object({ title: z.string().min(1), align: z.enum(['left', 'center']) }),
  upgrades: {
    1: ({ heading, ...rest }) => ({ ...rest, title: heading }),
    2: (s) => ({ ...s, align: 'left' }),
  },
};
const callout: BlockDefinition = {
  type: 'callout',
  version: 1,
  settings: z.object({ text: z.string() }),
};
const defs: BlockDefinitions = new Map([
  ['hero', hero],
  ['callout', callout],
]);

describe('upgradeBlock', () => {
  it('chains every upgrade from the saved version to the current one', () => {
    const saved = { type: 'hero', version: 1, id: 'top', settings: { heading: 'Hi' } };
    const result = upgradeBlock(defs, saved);
    expect(result).toEqual({
      ok: true,
      steps: 2,
      block: { type: 'hero', version: 3, id: 'top', settings: { title: 'Hi', align: 'left' } },
    });
    expect(saved.settings).toEqual({ heading: 'Hi' });
  });

  it('starts the chain where the block is', () => {
    const result = upgradeBlock(defs, { type: 'hero', version: 2, settings: { title: 'Hi' } });
    expect(result.ok && result.steps).toBe(1);
  });

  it('leaves a current block as it is', () => {
    const block = { type: 'callout', version: 1, settings: { text: 'Note' } };
    expect(upgradeBlock(defs, block)).toEqual({ ok: true, steps: 0, block });
  });

  it('refuses a type the release lacks', () => {
    const result = upgradeBlock(defs, { type: 'gallery', version: 1, settings: {} });
    expect(!result.ok && result.problem.problem).toBe('unknown_type');
  });

  it('refuses a version newer than the release knows', () => {
    const result = upgradeBlock(defs, { type: 'hero', version: 4, settings: {} });
    expect(!result.ok && result.problem.problem).toBe('newer_version');
  });

  it('refuses a gap in the chain, naming the missing step', () => {
    const gappy = new Map([
      ['hero', { ...hero, upgrades: { 1: hero.upgrades?.[1] } } as BlockDefinition],
    ]);
    const result = upgradeBlock(gappy, { type: 'hero', version: 1, settings: { heading: 'Hi' } });
    expect(!result.ok && result.problem).toMatchObject({ problem: 'missing_upgrade', from: 2 });
  });

  it('refuses an upgrade that produces invalid settings', () => {
    const result = upgradeBlock(defs, { type: 'hero', version: 1, settings: { heading: '' } });
    expect(!result.ok && result.problem).toMatchObject({
      problem: 'invalid_settings',
      issues: [{ path: 'title' }],
    });
  });

  it('refuses each unknown setting at its own name', () => {
    const strict: BlockDefinitions = new Map([
      ['callout', { ...callout, settings: z.object({ text: z.string() }).strict() }],
    ]);
    const result = upgradeBlock(strict, {
      type: 'callout',
      version: 1,
      settings: { text: 'Hi', extra: 1, more: 2 },
    });
    expect(!result.ok && result.problem.issues?.map((issue) => issue.path)).toEqual([
      'extra',
      'more',
    ]);
    expect(issuePaths({ path: ['a'], message: 'm', code: 'unrecognized_keys', keys: [] })).toEqual([
      { path: 'a', message: 'm' },
    ]);
  });

  it('refuses an upgrade that throws', () => {
    const throwing = new Map([
      [
        'hero',
        {
          ...hero,
          upgrades: {
            ...hero.upgrades,
            2: () => {
              throw new Error('no');
            },
          },
        },
      ],
    ]);
    const result = upgradeBlock(throwing, { type: 'hero', version: 2, settings: { title: 'Hi' } });
    expect(!result.ok && result.problem).toMatchObject({ problem: 'upgrade_failed', from: 2 });
  });
});

describe('checkBody', () => {
  it('upgrades a whole body and counts the blocks that changed', () => {
    const body = Body.parse([
      { type: 'hero', version: 2, settings: { title: 'Hi' } },
      { type: 'callout', version: 1, settings: { text: 'Note' } },
    ]);
    const result = checkBody(defs, body);
    expect(result.ok && result.upgraded).toBe(1);
    expect(result.ok && result.body.map((b) => b.version)).toEqual([3, 1]);
  });

  it('reports every problem with its place in the body', () => {
    const result = checkBody(defs, [
      { type: 'callout', version: 1, id: 'a', settings: { text: 'x' } },
      { type: 'gallery', version: 1, settings: {} },
      { type: 'callout', version: 1, id: 'a', settings: { text: 'y' } },
      { type: 'callout', version: 1, settings: { text: 3 } },
    ]);
    expect(!result.ok && result.problems.map((p) => [p.index, p.problem])).toEqual([
      [1, 'unknown_type'],
      [2, 'duplicate_id'],
      [3, 'invalid_settings'],
    ]);
  });

  it('refuses a type the kind doesn’t allow, even one the release knows', () => {
    const result = checkBody(
      defs,
      [
        { type: 'callout', version: 1, settings: { text: 'x' } },
        { type: 'hero', version: 3, id: 'top', settings: { title: 'Hi', align: 'left' } },
        { type: 'hero', version: 3, settings: { title: 'Again', align: 'left' } },
      ],
      ['callout'],
    );
    expect(!result.ok && result.problems).toEqual([
      { index: 1, type: 'hero', version: 3, id: 'top', problem: 'not_allowed' },
      { index: 2, type: 'hero', version: 3, problem: 'not_allowed' },
    ]);
    expect(checkBody(defs, [], ['callout']).ok).toBe(true);
  });

  it('accepts an empty body', () => {
    expect(checkBody(defs, [])).toEqual({ ok: true, body: [], upgraded: 0 });
  });
});
