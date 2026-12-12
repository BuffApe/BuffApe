// @vitest-environment jsdom
// The editor's block commands on a real (headless) editor: a picked block takes the empty line or
// goes after the caret's block; blocks move up and down and are removed; a heading's level and a
// form block's settings change in place.
import type { SavedBlock } from '@buffcore/contracts/content';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { coreBlocks } from '../../blocks/core/index.ts';
import { insertBlock, moveBlock, onEmptyLine, selectedIndex, setBlockAt } from './commands.ts';
import { toBlocks, toDoc } from './convert.ts';
import { editorSchema } from './schema.ts';

const defs = new Map(coreBlocks.map((d) => [d.type, d]));
const para = (text: string): SavedBlock => ({ type: 'paragraph', version: 1, settings: { text } });
let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function open(body: SavedBlock[]) {
  editor = new Editor({ extensions: editorSchema(undefined, defs), content: toDoc(body, defs) });
  return editor;
}
/** Put the caret inside the block at `index`. */
function caretIn(e: Editor, index: number) {
  let pos = 1;
  for (let i = 0; i < index; i++) pos += e.state.doc.child(i).nodeSize;
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos)));
}
const types = (e: Editor) => toBlocks(e.getJSON()).map((b) => b.type);

describe('block commands', () => {
  it('puts a picked block on the empty line, else after the caret’s block', () => {
    const e = open([para('One'), para('')]);
    caretIn(e, 1);
    expect(selectedIndex(e)).toBe(1);
    expect(onEmptyLine(e)).toBe(true);
    insertBlock(e, defs, 'heading');
    expect(types(e)).toEqual(['paragraph', 'heading']);
    caretIn(e, 0);
    expect(onEmptyLine(e)).toBe(false);
    insertBlock(e, defs, 'image');
    expect(types(e)).toEqual(['paragraph', 'image', 'heading']);
  });

  it('moves a block up and down, keeps it in the body, and removes it', () => {
    const e = open([para('A'), para('B'), para('C')]);
    const texts = () => toBlocks(e.getJSON()).map((b) => b.settings.text);
    moveBlock(e, defs, 0, -1);
    expect(texts()).toEqual(['A', 'B', 'C']);
    moveBlock(e, defs, 0, 1);
    expect(texts()).toEqual(['B', 'A', 'C']);
    moveBlock(e, defs, 2, 1);
    expect(texts()).toEqual(['B', 'A', 'C']);
    moveBlock(e, defs, 1, 0);
    expect(texts()).toEqual(['B', 'C']);
    moveBlock(e, defs, 9, 0);
    expect(texts()).toEqual(['B', 'C']);
  });

  it('changes a heading’s level and an image’s settings in place', () => {
    const e = open([
      { type: 'heading', version: 1, settings: { level: 2, text: 'Title' } },
      { type: 'image', version: 1, settings: {} },
    ]);
    setBlockAt(e, 0, { level: 3 });
    setBlockAt(e, 1, { uploadId: 'u1', alt: 'A cat' });
    setBlockAt(e, 5, { level: 4 });
    expect(toBlocks(e.getJSON()).map((b) => b.settings)).toEqual([
      { level: 3, text: 'Title' },
      { uploadId: 'u1', alt: 'A cat' },
    ]);
  });
});
