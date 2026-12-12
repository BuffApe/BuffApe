// The editor's document and a record's body, both ways (docs/plans/content-editor-spike.md): one
// top-level Tiptap node per block. What is saved is our block list, never the editor's tree.
import {
  type BlockDefinitions,
  type BlockProblemCode,
  type SavedBlock,
  upgradeBlock,
} from '@buffcore/contracts/content';
import type { JSONContent } from '@tiptap/core';

/**
 * The node every block without its own text node becomes (the image and each block a piece
 * adds): an atom whose view is the block's admin form, or the form made from its schema. A block
 * this release can't show (a type it lacks, a newer version, a failed upgrade) is kept the same
 * way, as it was saved, with the problem named, so a save never loses it.
 */
export const BLOCK_NODE = 'formBlock';

/** The blocks typed inline: their text is the node's text, everything else its attributes. */
const TEXT_BLOCKS = new Set(['paragraph', 'heading']);

export interface BlockAttrs {
  type: string;
  version: number;
  id: string | null;
  settings: Record<string, unknown>;
  /** Why this release can't show it; null when it can. */
  refused: BlockProblemCode | null;
}

const textOf = (node: JSONContent): string =>
  (node.content ?? [])
    .map((child) => (child.type === 'hardBreak' ? '\n' : (child.text ?? '')))
    .join('');

const inline = (text: string): JSONContent[] => (text ? [{ type: 'text', text }] : []);

/** A block as the editor holds it. A block saved at an older version is upgraded on load. */
export function blockToNode(block: SavedBlock, defs: BlockDefinitions): JSONContent {
  const upgraded = upgradeBlock(defs, block);
  const id = block.id ?? null;
  if (!upgraded.ok)
    return {
      type: BLOCK_NODE,
      attrs: { ...block, id, refused: upgraded.problem.problem } satisfies BlockAttrs,
    };
  const { type, version, settings } = upgraded.block;
  if (type === 'paragraph')
    return { type, attrs: { id, version }, content: inline(String(settings.text ?? '')) };
  if (type === 'heading')
    return {
      type,
      attrs: { id, version, level: settings.level },
      content: inline(String(settings.text ?? '')),
    };
  return {
    type: BLOCK_NODE,
    attrs: { type, version, id, settings, refused: null } satisfies BlockAttrs,
  };
}

/** The editor's one empty line: a document always holds a block, so an empty body gets this. */
const EMPTY_LINE: JSONContent = { type: 'paragraph', attrs: { id: null, version: 1 } };

/** The editor's document for a body: one top-level node per block, upgraded on load. */
export function toDoc(body: readonly SavedBlock[], defs: BlockDefinitions): JSONContent {
  const content = body.map((block) => blockToNode(block, defs));
  return { type: 'doc', content: content.length ? content : [EMPTY_LINE] };
}

/** A document of only the empty line is an empty body. */
const onlyEmptyLine = (nodes: readonly JSONContent[]) =>
  nodes.length === 1 && nodes[0]?.type === 'paragraph' && !nodes[0].attrs?.id && !textOf(nodes[0]);

const withId = (block: SavedBlock, id: unknown): SavedBlock =>
  typeof id === 'string' && id ? { ...block, id } : block;

/** One top-level node back to its block; a node that is no block (none the schema allows) is dropped. */
function nodeToBlock(node: JSONContent): SavedBlock | null {
  const attrs = node.attrs ?? {};
  if (node.type && TEXT_BLOCKS.has(node.type)) {
    const text = textOf(node);
    // A typed block takes its node's version, which the editor's schema sets to the current one.
    const version = Number(attrs.version ?? 1);
    if (node.type === 'paragraph')
      return withId({ type: 'paragraph', version, settings: { text } }, attrs.id);
    return withId(
      { type: 'heading', version, settings: { level: Number(attrs.level ?? 2), text } },
      attrs.id,
    );
  }
  if (node.type !== BLOCK_NODE) return null;
  const { type, version, settings } = attrs as BlockAttrs;
  return withId({ type, version, settings: settings ?? {} }, attrs.id);
}

/**
 * The body to save from the editor's document, every top-level node in order: `toDoc` then
 * `toBlocks` gives back the body exactly, at this release's block versions. (A body of one empty
 * paragraph with no ID comes back empty: it is the editor's empty line.)
 */
export function toBlocks(doc: JSONContent): SavedBlock[] {
  const nodes = doc.content ?? [];
  if (onlyEmptyLine(nodes)) return [];
  return nodes.flatMap((node) => {
    const block = nodeToBlock(node);
    return block ? [block] : [];
  });
}
