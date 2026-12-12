// The start's checks on block definitions: keyed by type, an upgrade from every earlier version,
// versions that only go up, and one owner per type; and where a refusal points.
import type { BlockDefinition } from '@buffcore/contracts/content';
import { defineModule, resolveComposition } from '@buffcore/server';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { paragraph } from './core/index.ts';
import { blocksRefused } from './errors.ts';
import { addBlocks, checkBlock } from './registry.ts';

const up = (s: Record<string, unknown>) => s;
const def = (more: Partial<BlockDefinition> = {}): BlockDefinition => ({
  type: 'note',
  version: 3,
  settings: z.object({}),
  upgrades: { 1: up, 2: up },
  ...more,
});

it('accepts a block with an upgrade from every earlier version', () => {
  expect(checkBlock(def(), 'note')).toBeUndefined();
  expect(checkBlock(def({ version: 1, upgrades: undefined }), 'note')).toBeUndefined();
});

it('refuses a block under another key, or with a type that isn’t one', () => {
  expect(checkBlock(def(), 'other')).toBe('its key must be its type, "note"');
  expect(checkBlock(def({ type: 'Note' }), 'Note')).toBe('"Note" isn\'t a block type');
});

it('refuses a version gap: a missing upgrade stops the start', () => {
  expect(checkBlock(def({ upgrades: { 2: up } }), 'note')).toBe(
    'it needs an upgrade from version 1',
  );
  expect(checkBlock(def({ upgrades: undefined }), 'note')).toBe(
    'it needs an upgrade from version 1',
  );
});

it('takes upload fields as paths of setting keys, and refuses others', () => {
  const uploads = (paths: unknown[]) => def({ uploads: paths as string[] });
  expect(checkBlock(uploads(['uploadId', 'cards.*.image', 'ids.*']), 'note')).toBeUndefined();
  for (const bad of ['', '*.image', 'cards..image', 'cards.', 'a-b', 7]) {
    expect(checkBlock(uploads([bad]), 'note')).toContain('its upload field');
  }
});

it('refuses versions that don’t only go up', () => {
  expect(checkBlock(def({ version: 0 }), 'note')).toContain('from 1, not 0');
  expect(checkBlock(def({ version: 1.5 }), 'note')).toContain('not 1.5');
  expect(checkBlock(def({ upgrades: { 1: up, 2: up, 3: up } }), 'note')).toBe(
    "an upgrade from version 3 doesn't lead to version 3",
  );
  expect(checkBlock(def({ upgrades: { 0: up, 1: up, 2: up } }), 'note')).toContain('version 0');
});

it('refuses two owners of one type, and a bad definition, at start', () => {
  const owner = defineModule({ key: 'publish', description: 'The registry’s owner.' });
  const a = defineModule({ key: 'a', description: 'One.', contributes: [addBlocks(def())] });
  const b = defineModule({ key: 'b', description: 'Two.', contributes: [addBlocks(def())] });
  expect(() => resolveComposition({ modules: [owner, a] })).not.toThrow();
  expect(() => resolveComposition({ modules: [owner, a, b] })).toThrow(
    '"note" in "publish.blocks" is added by "a" and "b"',
  );
  // A core block is publish's own: defining it again stops the start.
  expect(checkBlock(paragraph, 'paragraph')).toBe(
    `"paragraph" is a core block: use it, don't define it again`,
  );
  const again = defineModule({
    key: 'd',
    description: 'Four.',
    contributes: [addBlocks(paragraph)],
  });
  expect(() => resolveComposition({ modules: [owner, again] })).toThrow('is a core block');
  const gap = defineModule({
    key: 'c',
    description: 'Three.',
    contributes: [addBlocks(def({ upgrades: {} }))],
  });
  expect(() => resolveComposition({ modules: [owner, gap] })).toThrow(
    'it needs an upgrade from version 1',
  );
});

it('points each problem at its block and field', () => {
  const error = blocksRefused('body/content/body', [
    { index: 3, type: 'heading', version: 1, problem: 'invalid_settings' },
    { index: 4, type: 'note', version: 1, problem: 'missing_upgrade', from: 1 },
  ]);
  expect(error).toMatchObject({ code: 'invalid_settings', status: 400 });
  expect(error.details?.issues).toEqual([
    { path: 'body/content/body/4/version', message: 'missing_upgrade' },
  ]);
});
