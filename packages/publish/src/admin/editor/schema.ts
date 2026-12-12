// The editor's schema: a document of blocks only, each one top-level node (the converter's shape).
// Paragraph and heading are typed inline; every other block is one atom, drawn by its form. The
// React layer passes the atom's view; without one (tests, the server) it has none.
import type { BlockDefinitions } from '@buffcore/contracts/content';
import { Extension, type Extensions, Node, type NodeViewRenderer } from '@tiptap/core';
import { history, redo, undo } from '@tiptap/pm/history';
import { BLOCK_NODE, type BlockAttrs, blockToNode } from './convert.ts';
import { withinLimits } from './validate.ts';

/**
 * Every block node keeps its block's ID and version, so a save gives back what was loaded. Neither
 * is ever read from pasted HTML (an `id` or `version` attribute on someone's page), nor carried to
 * the new block when Enter splits one; `sound.ts` gives a new block its ID.
 */
const notFromHtml = () => null;
const blockAttrs = (version: number) => ({
  id: { default: null, parseHTML: notFromHtml, keepOnSplit: false },
  version: { default: version, parseHTML: () => version, keepOnSplit: false },
});

const Doc = Node.create({ name: 'doc', topNode: true, content: 'block+' });
const Text = Node.create({ name: 'text', group: 'inline' });
const HardBreak = Node.create({
  name: 'hardBreak',
  group: 'inline',
  inline: true,
  selectable: false,
  parseHTML: () => [{ tag: 'br' }],
  renderHTML: () => ['br'],
});

const Paragraph = Node.create({
  name: 'paragraph',
  group: 'block',
  content: 'inline*',
  addAttributes: () => blockAttrs(1),
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: () => ['p', 0],
});

const Heading = Node.create({
  name: 'heading',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes: () => ({ ...blockAttrs(1), level: { default: 2, parseHTML: notFromHtml } }),
  parseHTML: () => [2, 3, 4].map((level) => ({ tag: `h${level}`, attrs: { level } })),
  renderHTML: ({ node }) => [`h${node.attrs.level}`, 0],
});

/**
 * A block copied out of the editor and pasted back: its type, version and settings travel in data
 * attributes (JSON, escaped by the DOM), and come back through the block's definition, its settings
 * checked against the block's schema. A pasted block is a new one: its ID is left behind. One this
 * editor can't take (settings too large or deep to read, not JSON, refused by the schema, a type or
 * version it lacks) is left out, and `dropped` is told.
 */
export function blockFromHtml(el: HTMLElement, defs: BlockDefinitions, dropped = () => {}) {
  const type = el.dataset.block;
  if (!type) return false;
  const text = el.dataset.settings ?? '{}';
  const settings = withinLimits(text) ? parse(text) : undefined;
  const version = Number(el.dataset.version) || 1;
  const node = settings && blockToNode({ type, version, settings }, defs);
  if (node?.type === BLOCK_NODE && !(node.attrs as BlockAttrs).refused)
    return node.attrs as BlockAttrs;
  dropped();
  return false;
}

/** Settings as JSON text to an object, or undefined. */
function parse(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Undo and redo (ProseMirror's history), with the usual keys. */
const History = Extension.create({
  name: 'history',
  addProseMirrorPlugins: () => [history()],
  addKeyboardShortcuts() {
    const run = (command: typeof undo) => () =>
      command(this.editor.state, this.editor.view.dispatch);
    return { 'Mod-z': run(undo), 'Mod-Shift-z': run(redo), 'Mod-y': run(redo) };
  },
});

/** The atom every other block becomes; `view` draws its form in the editor. */
const blockNode = (
  view?: NodeViewRenderer,
  defs: BlockDefinitions = new Map(),
  dropped?: () => void,
) =>
  Node.create({
    name: BLOCK_NODE,
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    // Every attribute comes from the block's data attributes (`blockFromHtml`), none from the
    // element's own attributes of the same names.
    addAttributes: () => ({
      type: { default: '', rendered: false, parseHTML: notFromHtml },
      version: { default: 1, rendered: false, parseHTML: notFromHtml },
      id: { default: null, rendered: false, parseHTML: notFromHtml, keepOnSplit: false },
      settings: { default: {}, rendered: false, parseHTML: notFromHtml },
      refused: { default: null, rendered: false, parseHTML: notFromHtml },
    }),
    parseHTML: () => [
      { tag: 'div[data-block]', getAttrs: (el) => blockFromHtml(el, defs, dropped) },
    ],
    renderHTML: ({ node }) => [
      'div',
      {
        'data-block': node.attrs.type,
        'data-version': String(node.attrs.version),
        'data-settings': JSON.stringify(node.attrs.settings),
      },
    ],
    ...(view ? { addNodeView: () => view } : {}),
  });

/**
 * The editor's extensions, the block atom drawn by `view` when given and read back by `defs`;
 * `dropped` hears of a pasted block left out.
 */
export const editorSchema = (
  view?: NodeViewRenderer,
  defs?: BlockDefinitions,
  dropped?: () => void,
): Extensions => [
  Doc,
  Text,
  HardBreak,
  Paragraph,
  Heading,
  blockNode(view, defs, dropped),
  History,
];
