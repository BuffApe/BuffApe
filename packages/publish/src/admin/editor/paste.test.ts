// @vitest-environment jsdom
// Cut and paste in the editor: a non-text block leaves as HTML with its type, version and
// settings, and comes back through its definition (a new block, its ID left behind), checked
// against its JSON Schema as the live editor has it; one that fails is left out; and undo.
import { type BlockDefinition, checkBody, type SavedBlock } from '@buffcore/contracts/content';
import { Editor, getSchema } from '@tiptap/core';
import { DOMParser, DOMSerializer, Node as PmNode } from '@tiptap/pm/model';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { coreBlocks } from '../../blocks/core/index.ts';
import { soundDoc } from './commands.ts';
import { toBlocks, toDoc } from './convert.ts';
import { blockFromHtml, editorSchema } from './schema.ts';
import { soundBody } from './sound.ts';
import { SETTINGS_MAX_BYTES, settingsOf, withinLimits } from './validate.ts';

const callout: BlockDefinition = {
  type: 'docs.callout',
  version: 2,
  settings: z.object({ tone: z.enum(['info', 'tip']), title: z.string() }).strict(),
  upgrades: { 1: (s) => ({ tone: s.kind, title: s.title }) },
};
const defs = new Map([...coreBlocks, callout].map((d) => [d.type, d]));
const ID = '01900000-0000-7000-8000-0000000000';
const body: SavedBlock[] = [
  { type: 'paragraph', version: 1, settings: { text: 'Words & <tags> "quoted".' } },
  {
    type: 'image',
    version: 1,
    id: 'hero',
    settings: { uploadId: `${ID}f1`, alt: 'A cat "Tom" & <friends>' },
  },
  { type: 'docs.callout', version: 2, settings: { tone: 'tip', title: 'Before you <start>' } },
];

/** Copy the body out as HTML, as the clipboard holds it, and paste it back. */
function cutAndPaste(blocks: SavedBlock[]) {
  const schema = getSchema(editorSchema(undefined, defs));
  const doc = PmNode.fromJSON(schema, toDoc(blocks, defs));
  const box = document.createElement('div');
  box.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
  return { html: box.innerHTML, back: toBlocks(DOMParser.fromSchema(schema).parse(box).toJSON()) };
}

describe('cut and paste', () => {
  it('round-trips an image and a piece’s block, settings escaped, as new blocks', () => {
    const { html, back } = cutAndPaste(body);
    expect(html).toContain('data-block="docs.callout"');
    expect(html).toContain(String.raw`\&quot;Tom\&quot;`);
    expect(back).toEqual(body.map(({ id: _, ...b }) => b));
  });

  const el = (attrs: Record<string, string>) => {
    const div = document.createElement('div');
    for (const [k, v] of Object.entries(attrs)) div.dataset[k] = v;
    return div;
  };

  it('upgrades an older block and leaves out an unknown or broken one', () => {
    const dropped = vi.fn();
    expect(
      blockFromHtml(
        el({ block: 'docs.callout', version: '1', settings: '{"kind":"info","title":"T"}' }),
        defs,
      ),
    ).toMatchObject({
      type: 'docs.callout',
      version: 2,
      settings: { tone: 'info', title: 'T' },
      refused: null,
    });
    const broken: Record<string, string>[] = [
      { block: 'pricing', settings: '{}' },
      { block: 'image', settings: '{oops' },
      { block: 'image', settings: '[1]' },
      { block: 'image' },
      { block: 'paragraph', settings: '{"text":"x"}' },
    ];
    for (const attrs of broken) expect(blockFromHtml(el(attrs), defs, dropped)).toBe(false);
    expect(dropped).toHaveBeenCalledTimes(5);
    expect(blockFromHtml(el({}), defs, dropped)).toBe(false);
    expect(dropped).toHaveBeenCalledTimes(5);
  });

  it('checks settings against the JSON Schema the editor is sent, never anything goes', () => {
    const live = new Map(
      [...coreBlocks, callout].map((d) => [
        d.type,
        { ...d, settings: settingsOf(z.toJSONSchema(d.settings, { io: 'input' }) as never) },
      ]),
    );
    const image = (uploadId: string) =>
      el({ block: 'image', settings: JSON.stringify({ uploadId, alt: '' }) });
    expect(blockFromHtml(image(`${ID}f1`), live)).toMatchObject({ refused: null });
    const dropped = vi.fn();
    expect(blockFromHtml(image('../admin/profiles/u1/export'), live, dropped)).toBe(false);
    expect(dropped).toHaveBeenCalledOnce();
    const extra = el({
      block: 'docs.callout',
      version: '2',
      settings: '{"tone":"tip","title":"T","x":1}',
    });
    expect(blockFromHtml(extra, live)).toBe(false);
    expect(settingsOf(null).safeParse({}).success).toBe(false);
    expect(settingsOf({ type: 'nonsense-type' }).safeParse({}).success).toBe(false);
  });

  it('refuses settings past 64 KB or 32 levels before reading them', () => {
    const deep = (n: number) => `${'['.repeat(n)}${']'.repeat(n)}`;
    expect(withinLimits(`{"a":${deep(31)}}`)).toBe(true);
    expect(withinLimits(`{"a":${deep(32)}}`)).toBe(false);
    expect(withinLimits(`{"a":"${'['.repeat(40)}\\"}`)).toBe(true);
    expect(withinLimits(`{"a":"${'x'.repeat(SETTINGS_MAX_BYTES)}"}`)).toBe(false);
    const dropped = vi.fn();
    const huge = el({ block: 'docs.callout', version: '2', settings: deep(100_000) });
    expect(() => blockFromHtml(huge, defs, dropped)).not.toThrow();
    expect(blockFromHtml(huge, defs, dropped)).toBe(false);
    const nested = el({ block: 'docs.callout', version: '2', settings: `{"a":${deep(40)}}` });
    expect(blockFromHtml(nested, defs, dropped)).toBe(false);
    expect(dropped).toHaveBeenCalledTimes(3);
  });

  it('tells the editor when a paste left a block out', () => {
    const dropped = vi.fn();
    const schema = getSchema(editorSchema(undefined, defs, dropped));
    const box = document.createElement('div');
    box.innerHTML = '<p>Kept</p><div data-block="pricing" data-settings="{}"></div>';
    const back = toBlocks(DOMParser.fromSchema(schema).parse(box).toJSON());
    expect(back).toEqual([{ type: 'paragraph', version: 1, settings: { text: 'Kept' } }]);
    expect(dropped).toHaveBeenCalledOnce();
  });
});

describe('a page pasted from elsewhere', () => {
  it('never takes its id or version attributes, and the draft then saves', () => {
    const editor = new Editor({ extensions: editorSchema(undefined, defs), content: '<p></p>' });
    const heading = '<h2 id="Getting_Started" version="9" level="7">Getting started</h2>';
    editor.commands.insertContent(
      `${heading}<p version="abc" id="x y">Words</p>${heading}` +
        `<div data-block="docs.callout" data-version="2" data-settings='{"tone":"tip","title":"T"}' id="Bad_Id" version="abc" type="image" settings="x"></div>`,
    );
    const pasted = toBlocks(editor.getJSON());
    expect(pasted.map((b) => [b.type, b.version, b.id])).toEqual([
      ['heading', 1, undefined],
      ['paragraph', 1, undefined],
      ['heading', 1, undefined],
      ['docs.callout', 2, undefined],
    ]);
    expect(pasted[0]?.settings).toEqual({ level: 2, text: 'Getting started' });
    let n = 0;
    expect(soundDoc(editor, defs, () => `b${++n}`)).toBe(true);
    const saved = toBlocks(editor.getJSON());
    expect(saved.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4']);
    expect(checkBody(defs, saved).ok).toBe(true);
    // Sound already: nothing changes, and undo doesn't take the IDs back.
    expect(soundDoc(editor, defs)).toBe(false);
    editor.destroy();
  });

  it('guards the save: bad, missing and repeated IDs, and bad versions, are made sound', () => {
    let n = 0;
    const fresh = () => `f${++n}`;
    const body = [
      { type: 'heading', version: 1, id: 'Getting_Started', settings: { level: 2, text: 'A' } },
      { type: 'heading', version: 1, id: 'same', settings: { level: 2, text: 'B' } },
      { type: 'heading', version: 1, id: 'same', settings: { level: 2, text: 'C' } },
      { type: 'paragraph', version: Number.NaN, settings: { text: 'D' } },
      { type: 'docs.callout', version: 0, id: 'ok-1', settings: { tone: 'tip', title: 'T' } },
    ] as SavedBlock[];
    const sound = soundBody(body, defs, fresh);
    expect(sound.map((b) => [b.id, b.version])).toEqual([
      ['f1', 1],
      ['same', 1],
      ['f2', 1],
      ['f3', 1],
      ['ok-1', 2],
    ]);
    expect(sound[1]).toBe(body[1]);
    expect(checkBody(defs, sound).ok).toBe(true);
    expect(checkBody(defs, body).ok).toBe(false);
    // By default a fresh ID is a new UUID; a type this release lacks gets version 1.
    const [made] = soundBody([{ type: 'gone', version: -1, settings: {} }], defs);
    expect(made).toMatchObject({ version: 1, id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    const editor = new Editor({
      extensions: editorSchema(undefined, defs),
      content: toDoc([{ type: 'paragraph', version: 1, settings: { text: 'A' } }], defs),
    });
    expect(soundDoc(editor, defs)).toBe(true);
    expect(toBlocks(editor.getJSON())[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    editor.destroy();
  });
});

describe('undo and redo', () => {
  it('takes a change back with the keys, and gives it again', () => {
    const editor = new Editor({
      extensions: editorSchema(undefined, defs),
      content: toDoc(body.slice(0, 1), defs),
    });
    const text = () => editor.state.doc.textContent;
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' More.');
    expect(text()).toContain('More.');
    const press = (key: string, shift = false) =>
      editor.view.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: shift, bubbles: true }),
      );
    press('z');
    expect(text()).not.toContain('More.');
    press('z', true);
    expect(text()).toContain('More.');
    press('z');
    press('y');
    expect(text()).toContain('More.');
    editor.destroy();
  });
});
