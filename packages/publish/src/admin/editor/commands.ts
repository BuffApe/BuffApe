// The editor's block commands, apart from its React parts: which block the caret is in, whether
// "/" opens the picker there, and adding, moving, removing and changing a top-level block.
import type { BlockDefinitions } from '@buffcore/contracts/content';
import type { Editor } from '@tiptap/core';
import { blockToNode, toBlocks, toDoc } from './convert.ts';
import { newBlock } from './picker-items.ts';
import { freshId, soundBody } from './sound.ts';

/** The top-level block the caret or selection is in. */
export const selectedIndex = (editor: Editor): number => editor.state.selection.$from.index(0);

/** Whether the caret sits on an empty paragraph: where "/" opens the picker. */
export function onEmptyLine(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  const node = editor.state.doc.maybeChild($from.index(0));
  return empty && node?.type.name === 'paragraph' && node.content.size === 0;
}

/** Put a picked block where the caret is: on its empty line, or after its block. */
export function insertBlock(editor: Editor, defs: BlockDefinitions, type: string): void {
  const node = blockToNode(newBlock(defs, type), defs);
  const index = selectedIndex(editor);
  const { doc } = editor.state;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  const here = doc.maybeChild(index);
  const replace = here?.type.name === 'paragraph' && here.content.size === 0;
  const to = here ? pos + here.nodeSize : pos;
  editor
    .chain()
    .focus()
    .insertContentAt(replace ? { from: pos, to } : to, node)
    .run();
}

/** Move the block at `index` one place up or down, or remove it. */
export function moveBlock(
  editor: Editor,
  defs: BlockDefinitions,
  index: number,
  step: -1 | 1 | 0,
): void {
  const body = toBlocks(editor.getJSON());
  const block = body[index];
  if (!block) return;
  body.splice(index, 1);
  if (step) body.splice(Math.max(0, Math.min(body.length, index + step)), 0, block);
  editor.commands.setContent(toDoc(body, defs), { emitUpdate: true });
}

/** Change the settings of the block at `index`: a heading's level, or a form block's settings. */
export function setBlockAt(editor: Editor, index: number, settings: Record<string, unknown>) {
  const { doc } = editor.state;
  const node = doc.maybeChild(index);
  if (!node) return;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  const attrs =
    node.type.name === 'heading'
      ? { ...node.attrs, level: settings.level }
      : { ...node.attrs, settings };
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, attrs));
}

/**
 * Give the document's blocks sound IDs and versions (`soundBody`), in the editor itself so they
 * stay the same from save to save, outside undo. The editor's one empty line keeps none. True
 * when something changed: the editor then updates again.
 */
export function soundDoc(editor: Editor, defs: BlockDefinitions, fresh = freshId): boolean {
  const blocks = toBlocks(editor.getJSON());
  const sound = soundBody(blocks, defs, fresh);
  const { doc } = editor.state;
  const tr = editor.state.tr;
  let pos = 0;
  sound.forEach((block, i) => {
    const node = doc.child(i);
    if (block !== blocks[i])
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: block.id, version: block.version });
    pos += node.nodeSize;
  });
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr.setMeta('addToHistory', false));
  return true;
}
