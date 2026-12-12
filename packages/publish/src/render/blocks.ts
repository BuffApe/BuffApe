// Blocks become HTML through a registry of renderers: each block type gives its own, at the
// version its definition is at. A block the release lacks, one not at its current version (an
// upgrade that failed on read), one whose settings don't parse, or one whose renderer throws
// renders as nothing and is logged; the page always renders (content.md, the CT19 rule).
import type { Body, SavedBlock } from '@buffcore/contracts/content';
import { type App, type Ctx, registry } from '@buffcore/server';
import { blocksOf } from '../blocks/registry.ts';
import { coreRenderers } from './core-blocks.ts';
import type { Words } from './frame.ts';
import { EMPTY, type Html, trusted } from './html.ts';
import { siteLocales } from './locales.ts';

/** What a renderer gets beside its block's settings. */
export interface BlockContext {
  /** The block's place in the body. */
  index: number;
  /** A heading's anchor, by its place in the body (`outline`). */
  anchors: ReadonlyMap<number, string>;
  /** An upload's public URL, or null while it has none. */
  mediaUrl(uploadId: string): string | null;
  /** The language the reader asked for, and a message in it (a block's own labels: "Tip"). */
  locale: string;
  t: Words;
}

/**
 * A block type's HTML: `render` gets settings already checked against the definition's current
 * version. Return `null` to render nothing (an image with no URL yet).
 */
export interface BlockRenderer {
  type: string;
  /** The definition's version this renderer draws; any other renders as nothing. */
  version: number;
  render(settings: never, context: BlockContext): Html | null;
  /**
   * The styles its HTML needs, the renderer's own (never content's): every page's head carries
   * them once, after the frame's. Theme tokens only, so light, dark and right to left follow.
   */
  css?: string;
}

/** The start's check on a renderer: keyed by its block's type, styles that stay inside `<style>`. */
export function checkRenderer(def: BlockRenderer, key: string): string | undefined {
  if (def.type !== key) return `its key must be its type, "${def.type}"`;
  // `</` would end the page's <style>, and the frame would drop every package's styles with it.
  if (def.css?.includes('</'))
    return `its css for "${key}" holds "</", which would end the page's styles`;
}

/** Block renderers, by type: a piece adds one beside each block it defines. */
export const blockRenderers = registry<BlockRenderer>('publish.renderers', {
  check: checkRenderer,
});

const core = new Map(coreRenderers.map((r) => [r.type, r]));

function rendererOf(app: App, type: string): BlockRenderer | undefined {
  return core.get(type) ?? blockRenderers.entries(app).get(type);
}

/** Why a block rendered as nothing, for the log. */
type Skip =
  | 'unknown_type'
  | 'not_current'
  | 'no_renderer'
  | 'invalid_settings'
  | 'failed'
  | 'empty';

function one(app: App, block: SavedBlock, context: BlockContext): Html | Skip {
  const def = blocksOf(app).get(block.type);
  if (!def) return 'unknown_type';
  if (block.version !== def.version) return 'not_current';
  const renderer = rendererOf(app, block.type);
  if (!renderer || renderer.version !== def.version) return 'no_renderer';
  const settings = def.settings.safeParse(block.settings);
  if (!settings.success) return 'invalid_settings';
  try {
    return renderer.render(settings.data as never, context) ?? 'empty';
  } catch {
    return 'failed';
  }
}

/** Every added renderer's styles, each once, for the head (core blocks' are the frame's own). */
export const rendererCss = (app: App): string =>
  [
    ...new Set([...blockRenderers.entries(app).values()].flatMap((r) => (r.css ? [r.css] : []))),
  ].join('\n');

/**
 * A body as HTML, block by block. A block that can't render is left out and logged with its type,
 * version, place and reason; the rest of the page renders. Without a locale, the product's
 * default language's words.
 */
export function renderBody(
  app: App,
  log: Ctx['log'],
  body: Body,
  given: Omit<BlockContext, 'index' | 'locale' | 't'> &
    Partial<Pick<BlockContext, 'locale' | 't'>> & {
      /** The body's first block's place in the record, when a layout renders it part by part. */
      first?: number;
    },
): Html {
  const { first = 0, ...rest } = given;
  const locale = rest.locale ?? siteLocales(app).fallback;
  const context = { ...rest, locale, t: rest.t ?? app.i18n.forLocale(locale) };
  const parts = body.map((block, at) => {
    const index = first + at;
    const out = one(app, block, { ...context, index });
    if (typeof out !== 'string') return out.html;
    if (out !== 'empty') {
      log.warn(
        { block: { type: block.type, version: block.version, index }, reason: out },
        'block not rendered',
      );
    }
    return EMPTY.html;
  });
  return trusted(parts.filter(Boolean).join('\n'));
}
