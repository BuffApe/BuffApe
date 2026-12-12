// @vitest-environment node
// The "/" picker's list: text first, each piece's blocks next, media last; filtered by what was
// typed and by the kind's allowed blocks; a pick inserts the block at its current version.
import type { BlockDefinition } from '@buffcore/contracts/content';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreBlocks } from '../../blocks/core/index.ts';
import { groupOf, newBlock, pickerGroups } from './picker-items.ts';

const callout: BlockDefinition = {
  type: 'docs.callout',
  version: 2,
  settings: z.object({}),
  upgrades: { 1: (s) => s },
  labelKey: 'docs.blocks.callout',
};
const bare: BlockDefinition = { type: 'docs.steps', version: 1, settings: z.object({}) };
const defs = new Map([callout, bare, ...coreBlocks].map((d) => [d.type, d]));
const words: Record<string, string> = {
  'publish.blocks.paragraph': 'Paragraph',
  'publish.blocks.heading': 'Heading',
  'publish.blocks.image': 'Image',
  'docs.blocks.callout': 'Callout',
};
const label = (key: string) => words[key] ?? key;

describe('the block picker', () => {
  it('groups text, then each piece, then media', () => {
    expect(pickerGroups(defs, { label })).toEqual([
      {
        group: 'text',
        items: [
          { type: 'paragraph', label: 'Paragraph' },
          { type: 'heading', label: 'Heading' },
        ],
      },
      {
        group: 'docs',
        items: [
          { type: 'docs.callout', label: 'Callout' },
          { type: 'docs.steps', label: 'docs.steps' },
        ],
      },
      { group: 'media', items: [{ type: 'image', label: 'Image' }] },
    ]);
    expect(['paragraph', 'image', 'docs.callout'].map(groupOf)).toEqual(['text', 'media', 'docs']);
  });

  it('filters by what was typed and by the kind’s blocks', () => {
    expect(pickerGroups(defs, { label, query: ' CALL ' })).toEqual([
      { group: 'docs', items: [{ type: 'docs.callout', label: 'Callout' }] },
    ]);
    const allowed = ['paragraph', 'image'];
    expect(pickerGroups(defs, { label, allowed }).map((g) => g.group)).toEqual(['text', 'media']);
  });

  it('inserts a block at its current version', () => {
    expect(newBlock(defs, 'paragraph')).toEqual({
      type: 'paragraph',
      version: 1,
      settings: { text: '' },
    });
    expect(newBlock(defs, 'heading').settings).toEqual({ level: 2, text: '' });
    expect(newBlock(defs, 'docs.callout')).toEqual({
      type: 'docs.callout',
      version: 2,
      settings: {},
    });
    expect(() => newBlock(defs, 'pricing')).toThrow('pricing');
  });
});
