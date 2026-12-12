// What every docs block shares: its definition and renderer made together (version 1, its label,
// the docs sheet), the settings' text kinds, rich text through publish's safe Markdown, and the
// tab row that tabs and code groups switch with radio buttons, so no script is needed.
import type { BlockDefinition } from '@buffcore/contracts/content';
import {
  type BlockContext,
  type BlockRenderer,
  type Html,
  html,
  markdown,
  safeHref,
} from '@buffcore/publish';
import { z } from 'zod';
import { DOCS_CSS, MAX_TABS } from './styles.ts';

/** A docs block: its definition (contract 1) and its server renderer, at the same version. */
export interface DocsBlock {
  definition: BlockDefinition;
  renderer: BlockRenderer;
}

/**
 * A docs block at version 1: `docs.<name>`, labelled `docs.blocks.<name>` in the editor's picker,
 * its settings a strict schema a generic form reads (text, choices, lists of objects), drawn with
 * the docs sheet. A later version adds `upgrades` here, kept forever.
 */
export function docsBlock<S extends z.ZodObject>(spec: {
  name: string;
  settings: S;
  render(settings: z.output<S>, context: BlockContext): Html | null;
  uploads?: readonly string[];
}): DocsBlock {
  const type = `docs.${spec.name}`;
  return {
    definition: {
      type,
      version: 1,
      settings: spec.settings as unknown as BlockDefinition['settings'],
      labelKey: `docs.blocks.${spec.name}`,
      ...(spec.uploads ? { uploads: spec.uploads } : {}),
    },
    renderer: {
      type,
      version: 1,
      render: spec.render as BlockRenderer['render'],
      css: DOCS_CSS,
    },
  };
}

/** A short line: a title or a label, shown as written. */
export const line = (max: number) => z.string().trim().min(1).max(max);

/** Rich text: publish's safe Markdown subset (marks, links, lists, fenced code). */
export const richText = (max = 20_000) => z.string().max(max);

/** A link target: only what `safeHref` keeps (a path here, a fragment, `http` or `https`). */
export const link = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .refine((href) => safeHref(href) !== null, 'a path on this site, or an http or https address');

/** Rich text as HTML, escaped first by the Markdown; empty text renders nothing. */
export const rich = (text: string): Html =>
  text.trim() ? html`<div class="dc-rich" translate="no">${markdown(text)}</div>` : html``;

/** A list of up to `MAX_TABS` items, at least one. */
export const tabList = <T extends z.ZodType>(item: T) => z.array(item).min(1).max(MAX_TABS);

/** A short, stable name from a block's settings: the same block draws the same page. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * A row of tabs over their panels, the first open: each tab a radio button and its label, so the
 * keyboard moves between them with the arrow keys and a screen reader names the choice. Without
 * styles every panel shows in order. The radios sit in a named radio group (the block's title, or
 * its kind's label in the reader's language); the group's `name` comes from the block's place and
 * settings, so two such blocks on one page never share one.
 */
export function tabSet(
  kind: 'tabs' | 'code',
  context: BlockContext,
  settings: { title?: string | undefined },
  tabs: readonly { label: string; panel: Html }[],
): Html {
  const label =
    settings.title ?? context.t(kind === 'tabs' ? 'docs.blocks.tabs' : 'docs.blocks.code_group');
  const name = `dc-${kind}-${context.index}-${hash(JSON.stringify(settings))}`;
  const row = tabs.map(
    (tab, i) =>
      html`<input class="dc-tab-input" type="radio" name="${name}" id="${name}-${i}"${i === 0 ? html` checked` : ''}><label class="dc-tab" for="${name}-${i}" translate="no">${tab.label}</label>`,
  );
  const panels = tabs.map((tab) => html`<div class="dc-panel">${tab.panel}</div>`);
  return html`<div class="dc-tabs dc-${kind}"><div class="dc-tab-row" role="radiogroup" aria-label="${label}">${row}</div><div class="dc-panels">${panels}</div></div>`;
}
