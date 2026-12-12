// Public pages through the page door: a request's path is resolved, then rendered in its layout
// inside the frame. The public side reads live versions only; a draft renders only through
// `previewRecord`, with `noindex` and never cached. Every answer says whether CT20 may keep it.
import {
  normalizePath,
  PREVIEW_RESPONSE_HEADERS,
  type RecordContent,
  type RecordKindDef,
  type RenderInput,
} from '@buffcore/contracts/content';
import { findItem, findVersionOrFail } from '@buffcore/modules/content';
import {
  type Ctx,
  notFound,
  type PageApp,
  type PageDef,
  type PageHtml,
  type PageRedirect,
  type PageRequest,
} from '@buffcore/server';
import { cachedPage } from '../cache/cache.ts';
import { pageTags } from '../cache/tags.ts';
import { recordKinds } from '../records/kinds.ts';
import { frameDocument, type View } from './frame.ts';
import type { Html } from './html.ts';
import { notFoundInput, recordInput } from './input.ts';
import { docsLayout, notFoundLayout, pageLayout, postLayout } from './layouts.ts';
import { localePath, siteLocales, splitLocale } from './locales.ts';
import { resolvePath } from './resolve.ts';
import { sourcesOf } from './sources.ts';

/**
 * A rendered page, whether a cache may keep it, the tags it is kept under (`cache/`), and until
 * when at most (a record whose window ends: `pageGates`).
 */
export type RenderedPage = PageHtml & {
  cacheable: boolean;
  tags: readonly string[];
  until?: Date | null;
};

export interface RenderOptions {
  /** Draw one theme mode; by default the page follows the reader's device setting. */
  mode?: 'light' | 'dark' | null;
  /** The share tags for the head (`shareTags`, read before rendering, for a live page only). */
  share?: Html | null;
}

function viewOf(ctx: Ctx, input: RenderInput, options: RenderOptions): View {
  const { app } = ctx;
  const t = app.i18n.forLocale(input.locale);
  const here = input.record ? localePath(app, input.locale, input.record.path) : '';
  const sources = sourcesOf(app, input.preview);
  const share = options.share ?? null;
  return { app, input, t, sources, mode: options.mode ?? null, here, share };
}

/**
 * A piece's own page in the frame (docs' search results, the blog's lists): `main` inside the
 * frame `input` gives (menus, places, language), titled `title` and the product's name, with
 * `options.head` (escaped HTML: the piece's own sheet, a feed's link, share tags) at the end of
 * the head. `main` is escaped HTML.
 */
export function renderFramed(
  ctx: Ctx,
  input: RenderInput,
  main: Html,
  title: string,
  options: { head?: Html } = {},
): string {
  return frameDocument(viewOf(ctx, input, {}), main, {
    title: `${title} · ${ctx.app.name}`,
    ...(options.head ? { head: options.head } : {}),
  });
}

/** A page's whole HTML document, from its input alone. */
export function renderPage(ctx: Ctx, input: RenderInput, options: RenderOptions = {}): string {
  const { app } = ctx;
  const view = viewOf(ctx, input, options);
  const t = view.t;
  const record = input.record;
  if (!record) {
    return frameDocument(view, notFoundLayout(view), {
      title: `${t('publish.page.missingTitle')} · ${app.name}`,
    });
  }
  const title = `${record.title} · ${app.name}`;
  if (input.layout === 'docs') {
    const { main, tabs } = docsLayout(view, record);
    return frameDocument(view, main, { title, tabs });
  }
  const main = input.layout === 'blog' ? postLayout(view, record) : pageLayout(view, record);
  return frameDocument(view, main, { title });
}

/** A live page's share tags; a source that fails leaves them out and is logged, never the page. */
async function shareOf(ctx: Ctx, input: RenderInput): Promise<Html | null> {
  if (input.preview || input.status !== 200 || !input.record) return null;
  try {
    return await sourcesOf(ctx.app).shareTags(ctx, input);
  } catch (error) {
    ctx.log.warn({ err: error }, 'share tags not rendered');
    return null;
  }
}

async function answer(
  ctx: Ctx,
  input: RenderInput,
  options: RenderOptions,
  root: string | null = null,
): Promise<RenderedPage> {
  const share = await shareOf(ctx, input);
  return {
    status: input.status,
    html: renderPage(ctx, input, { ...options, share }),
    headers: {
      'content-language': input.locale,
      ...(input.preview ? PREVIEW_RESPONSE_HEADERS : {}),
      ...(input.status === 404 ? { 'x-robots-tag': 'noindex' } : {}),
    },
    cacheable: !input.preview,
    tags: pageTags(input, root, siteLocales(ctx.app).fallback),
  };
}

/** Answer a public path: a live record's page, a redirect, or the not-found page (404). */
export async function answerPath(
  request: PageRequest,
  ctx: Ctx,
  options: RenderOptions = {},
): Promise<PageRedirect | RenderedPage> {
  const resolved = await resolvePath(ctx.app, ctx.em, request);
  if (resolved.type === 'redirect') return { redirect: resolved.to, status: resolved.status };
  if (resolved.type === 'not_found') {
    const { path } = splitLocale(ctx.app, normalizePath(request.path));
    return answer(ctx, await notFoundInput(ctx, resolved.locale, path), options);
  }
  // When the record's window ends, from the resolver's own check: a render that crosses it is
  // never kept past it.
  const { live, locale, until } = resolved;
  const input = await recordInput(ctx, live, { locale, preview: false });
  const page = await answer(ctx, input, options, live.item.sourceItemId ?? live.item.id);
  return until ? { ...page, until } : page;
}

/**
 * A record's draft as its page will look, for a preview (the token's actor, `x-ape-preview`): the
 * draft, else the live version, with a preview banner and `noindex`, never cached. Nothing here
 * is reachable from a public path.
 */
export async function previewRecord(
  ctx: Ctx,
  itemId: string,
  options: RenderOptions = {},
): Promise<RenderedPage> {
  if (!ctx.actor?.preview) throw notFound();
  const item = await findItem(ctx.em, { id: itemId });
  if (!item || !recordKinds.entries(ctx.app).has(item.kind)) throw notFound();
  const versionId = item.draftVersionId ?? item.liveVersionId;
  if (!versionId) throw notFound();
  const version = await findVersionOrFail(ctx.em, { id: versionId });
  const shown = { item, version, content: version.content as RecordContent };
  return answer(
    ctx,
    await recordInput(ctx, shown, { locale: item.locale, preview: true }),
    options,
  );
}

/** The page door's handler for record pages: kept once rendered (`cache/`). */
export const recordPageHandler = (request: PageRequest, ctx: Ctx) =>
  cachedPage(request, ctx, () => answerPath(request, ctx));

/**
 * The page door's paths for record kinds, as a function of the app (resolved at start): each
 * kind's prefix and everything under it (`/docs`, the docs home, and `/docs/*`), in the default
 * language and under each of the product's other languages (`/es/docs`, `/es/docs/*`). A kind
 * with no prefix takes any free path, so it is served by the site's own page (CT15). A piece puts
 * it in its `pages`: `pages: recordPages([docKind])`.
 */
export function recordPages(kinds: readonly RecordKindDef[]): (app: PageApp) => PageDef[] {
  const prefixes = [...new Set(kinds.flatMap((k) => (k.pathPrefix ? [k.pathPrefix] : [])))];
  return (app) => {
    const langs = [
      '',
      ...siteLocales(app)
        .all.slice(1)
        .map((l) => `/${l.toLowerCase()}`),
    ];
    return langs.flatMap((lang) =>
      prefixes.flatMap((prefix) => [
        { path: `${lang}${prefix}`, handler: recordPageHandler },
        { path: `${lang}${prefix}/*`, handler: recordPageHandler },
      ]),
    );
  };
}
