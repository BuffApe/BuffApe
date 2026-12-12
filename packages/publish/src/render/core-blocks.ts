// The core blocks' HTML: a paragraph (safe Markdown), a heading (with its anchor for "On this
// page") and an image (alt text, the upload's URL). Pieces copy this shape for their own blocks.
import type { Body } from '@buffcore/contracts/content';
import type { BlockRenderer } from './blocks.ts';
import { html, trusted } from './html.ts';
import { markdown } from './markdown.ts';

export const paragraphRenderer: BlockRenderer = {
  type: 'paragraph',
  version: 1,
  render: (settings: { text: string }) => markdown(settings.text),
};

export const headingRenderer: BlockRenderer = {
  type: 'heading',
  version: 1,
  render: (settings: { level: number; text: string }, { index, anchors }) => {
    // The definition's schema holds the level to 2, 3 or 4, so the tag is one of three.
    const tag = trusted(`h${settings.level}`);
    return html`<${tag} id="${anchors.get(index)}">${settings.text}</${tag}>`;
  },
};

export const imageRenderer: BlockRenderer = {
  type: 'image',
  version: 1,
  render: (settings: { uploadId: string; alt: string }, { mediaUrl }) => {
    const src = mediaUrl(settings.uploadId);
    if (!src) return null;
    return html`<figure class="pp-figure"><img src="${src}" alt="${settings.alt}" loading="lazy" decoding="async"></figure>`;
  },
};

export const coreRenderers: BlockRenderer[] = [paragraphRenderer, headingRenderer, imageRenderer];

/** A heading in the body: its place, level, text and anchor. */
export interface OutlineEntry {
  index: number;
  level: number;
  text: string;
  id: string;
}

const slug = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'section';

/**
 * Prefixes block renderers keep for their own IDs (publish's frame `pp-`, docs' `dc-`, as a radio
 * of a tab set): a heading never takes one, so a link to it can't land on, or clash with, those.
 */
export const RESERVED_ID_PREFIXES = ['pp-', 'dc-'] as const;

const reserved = (id: string) => RESERVED_ID_PREFIXES.some((p) => id.toLowerCase().startsWith(p));

/** A generated anchor, moved out of a reserved prefix (`dc-tabs` becomes `h-dc-tabs`). */
const anchorOf = (id: string) => (reserved(id) ? `h-${id}` : id);

/**
 * The body's headings at levels 2 and 3, each with a unique anchor: its block's `id` when it has
 * one, unless it starts with a reserved prefix, else a slug of its text. The anchors are unique
 * on the page.
 */
export function outline(body: Body): OutlineEntry[] {
  const used = new Set<string>();
  const entries: OutlineEntry[] = [];
  body.forEach((block, index) => {
    if (block.type !== 'heading') return;
    const { level, text } = block.settings as { level?: unknown; text?: unknown };
    if (typeof text !== 'string' || typeof level !== 'number') return;
    const own = typeof block.id === 'string' && /^[\w-]+$/.test(block.id) ? block.id : null;
    const base = own && !reserved(own) ? own : anchorOf(slug(text));
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    entries.push({ index, level, text, id });
  });
  return entries;
}
