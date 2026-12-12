// What every site section shares: its definition and renderer made together (version 1, its label
// and picker group, the site sheet), the settings' text kinds, and the small pieces sections draw
// with: a section's box and heading, a button, a picture. Every value goes through `html`, which
// escapes it; links keep only what `safeHref` keeps (a path here, `http`, `https`).
import { zId } from '@buffcore/contracts';
import type { BlockDefinition } from '@buffcore/contracts/content';
import {
  type BlockContext,
  type BlockRenderer,
  type Html,
  html,
  safeHref,
} from '@buffcore/publish';
import { z } from 'zod';
import { SITE_CSS } from './styles.ts';

/** A site section: its definition (contract 1) and its server renderer, at the same version. */
export interface SiteBlock {
  definition: BlockDefinition;
  renderer: BlockRenderer;
}

/**
 * A site section at version 1: `site.<name>`, labelled `site.blocks.<name>` in the editor's picker
 * under "Page sections", its settings a strict schema a generic form reads (top-level text,
 * choices, and lists), drawn with the site sheet. A later version adds `upgrades`, kept forever.
 */
export function siteBlock<S extends z.ZodObject>(spec: {
  name: string;
  settings: S;
  render(settings: z.output<S>, context: BlockContext): Html | null;
  uploads?: readonly string[];
}): SiteBlock {
  const type = `site.${spec.name}`;
  const definition = {
    type,
    version: 1,
    settings: spec.settings as unknown as BlockDefinition['settings'],
    labelKey: `site.blocks.${spec.name}`,
    group: 'site.blocks.group',
    ...(spec.uploads ? { uploads: spec.uploads } : {}),
  };
  return {
    definition,
    renderer: { type, version: 1, render: spec.render as BlockRenderer['render'], css: SITE_CSS },
  };
}

/** A line that must be there: a title, a name, a button's words. */
export const line = (max: number) => z.string().trim().min(1).max(max);

/** Text that may be left empty: shown only when there is some. */
export const text = (max: number) => z.string().trim().max(max).default('');

/** A link target: only what `safeHref` keeps (a path here, a fragment, `http` or `https`). */
export const link = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .refine((href) => safeHref(href) !== null, 'a path on this site, or an http or https address');

/** An upload from the media library (`content_media`), shown at its public URL. */
export const upload = zId;

/** A section's box: the page's width (or the reading column's), the same rhythm in every one. */
export function box(
  name: string,
  inner: Html,
  options: { narrow?: boolean; tone?: 'sunken' } = {},
): Html {
  const classes = `st st-${name}${options.tone ? ` st-${options.tone}` : ''}`;
  const width = options.narrow ? 'st-wrap st-narrow' : 'st-wrap';
  return html`<section class="${classes}"><div class="${width}">${inner}</div></section>`;
}

/** A section's title and line, centered over it; nothing when it has neither. */
export function head(title: string, line = ''): Html {
  if (!title && !line) return html``;
  return html`<header class="st-head">${title ? html`<h2 translate="no">${title}</h2>` : ''}${line ? html`<p translate="no">${line}</p>` : ''}</header>`;
}

/** A link drawn as a button (pages run without JavaScript); nothing without words or a safe target. */
export function button(label: string, target: string | undefined, look: 'primary' | 'secondary') {
  const href = target ? safeHref(target) : null;
  if (!label || !href) return html``;
  return html`<a class="st-button st-${look}" href="${href}" translate="no">${label}</a>`;
}

/** A picture from the library, with its alt text; nothing while the upload has no public URL. */
export function picture(
  context: BlockContext,
  uploadId: string | undefined,
  alt: string,
  ratio: 'wide' | 'photo',
): Html | null {
  const src = uploadId ? context.mediaUrl(uploadId) : null;
  if (!src) return null;
  return html`<div class="st-picture st-${ratio}"><img src="${src}" alt="${alt}" loading="lazy" decoding="async"></div>`;
}
