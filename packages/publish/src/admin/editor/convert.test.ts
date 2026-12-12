// @vitest-environment node
// The editor's converter: a body becomes one top-level node per block and comes back exactly; a
// block saved at an older version is upgraded on load; a block this release can't show is kept
// as it was saved, its problem named, so a save never loses it.
import type { BlockDefinition, SavedBlock } from '@buffcore/contracts/content';
import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreBlocks } from '../../blocks/core/index.ts';
import { BLOCK_NODE, toBlocks, toDoc } from './convert.ts';
import { editorSchema } from './schema.ts';

const callout: BlockDefinition = {
  type: 'guides.callout',
  version: 2,
  settings: z.object({ tone: z.enum(['info', 'tip']), title: z.string() }).strict(),
  upgrades: { 1: (s) => ({ tone: s.kind === 'hint' ? 'tip' : 'info', title: s.heading }) },
};
const defs = new Map([...coreBlocks, callout].map((d) => [d.type, d]));
const UPLOAD = '01900000-0000-7000-8000-0000000000f1';

const body: SavedBlock[] = [
  { type: 'heading', version: 1, id: 'install', settings: { level: 2, text: 'Install' } },
  { type: 'paragraph', version: 1, settings: { text: 'Run **this**.\nThen [that](/docs/x).' } },
  { type: 'paragraph', version: 1, settings: { text: '' } },
  { type: 'image', version: 1, id: 'shot', settings: { uploadId: UPLOAD, alt: 'A screen' } },
  { type: 'guides.callout', version: 2, settings: { tone: 'tip', title: 'Already?' } },
];

describe('the converter', () => {
  it('makes one top-level node per block and round-trips exactly', () => {
    const doc = toDoc(body, defs);
    expect(doc.content?.map((n) => n.type)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      BLOCK_NODE,
      BLOCK_NODE,
    ]);
    expect(doc.content?.[0]).toEqual({
      type: 'heading',
      attrs: { id: 'install', version: 1, level: 2 },
      content: [{ type: 'text', text: 'Install' }],
    });
    expect(toBlocks(doc)).toEqual(body);
    // Twice round is the same again: nothing drifts.
    expect(toBlocks(toDoc(toBlocks(doc), defs))).toEqual(body);
  });

  it('upgrades a block saved at an older version on load', () => {
    const old: SavedBlock = {
      type: 'guides.callout',
      version: 1,
      id: 'note',
      settings: { kind: 'hint', heading: 'Already installed?' },
    };
    const doc = toDoc([old], defs);
    expect(doc.content?.[0]?.attrs).toMatchObject({ version: 2, refused: null });
    expect(toBlocks(doc)).toEqual([
      {
        type: 'guides.callout',
        version: 2,
        id: 'note',
        settings: { tone: 'tip', title: 'Already installed?' },
      },
    ]);
  });

  it('keeps a block this release can’t show as saved, naming why', () => {
    const missing: SavedBlock = { type: 'pricing', version: 1, settings: { plans: 3 } };
    const newer: SavedBlock = { type: 'paragraph', version: 9, settings: { words: 'x' } };
    const broken: SavedBlock = { type: 'guides.callout', version: 1, settings: {} };
    const doc = toDoc([missing, newer, broken], defs);
    expect(doc.content?.map((n) => n.attrs?.refused)).toEqual([
      'unknown_type',
      'newer_version',
      'invalid_settings',
    ]);
    expect(toBlocks(doc)).toEqual([missing, newer, broken]);
  });

  it('reads what the editor typed: text nodes and line breaks, an unknown node dropped', () => {
    const typed = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: null },
          content: [
            { type: 'text', text: 'One' },
            { type: 'hardBreak' },
            { type: 'text', text: 'two' },
          ],
        },
        { type: 'heading', attrs: {}, content: [{ type: 'text', text: 'Untitled level' }] },
        { type: 'horizontalRule' },
        { type: BLOCK_NODE, attrs: { type: 'image', version: 1, id: '' } },
      ],
    };
    expect(toBlocks(typed)).toEqual([
      { type: 'paragraph', version: 1, settings: { text: 'One\ntwo' } },
      { type: 'heading', version: 1, settings: { level: 2, text: 'Untitled level' } },
      { type: 'image', version: 1, settings: {} },
    ]);
    expect(toBlocks({ type: 'doc' })).toEqual([]);
  });
});

describe('the editor schema', () => {
  const schema = getSchema(editorSchema());
  it('accepts every document the converter makes, the empty one too', () => {
    const doc = toDoc(body, defs);
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow();
    expect(schema.nodeFromJSON(doc).childCount).toBe(body.length);
    const empty = toDoc([], defs);
    expect(() => schema.nodeFromJSON(empty).check()).not.toThrow();
    expect(toBlocks(empty)).toEqual([]);
    // What the editor gives back is what it was given.
    expect(toBlocks(schema.nodeFromJSON(doc).toJSON())).toEqual(body);
  });

  it('keeps blocks at the top level only', () => {
    const nested = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: BLOCK_NODE }] }],
    };
    expect(() => schema.nodeFromJSON(nested).check()).toThrow();
  });

  it('writes each block node as HTML, and draws the atom with the view it is given', () => {
    const doc = schema.nodeFromJSON(toDoc(body, defs));
    const html = doc.content.content.map((node) => node.type.spec.toDOM?.(node));
    expect(html.slice(0, 4)).toEqual([
      ['h2', 0],
      ['p', 0],
      ['p', 0],
      [
        'div',
        {
          'data-block': 'image',
          'data-version': '1',
          'data-settings': JSON.stringify(body.find((b) => b.type === 'image')?.settings),
        },
      ],
    ]);
    const hardBreak = schema.nodes.hardBreak;
    expect(hardBreak?.spec.toDOM?.(hardBreak.create())).toEqual(['br']);
    const view = () => ({}) as never;
    const atom = editorSchema(view).find((e) => e.name === BLOCK_NODE) as {
      config: { addNodeView?: () => unknown };
    };
    expect(atom.config.addNodeView?.()).toBe(view);
  });
});
