// The docs as Markdown through the page door, signed out like every public page: each live doc at
// its path plus `.md` (`/docs/install.md`, `/docs.md` for the docs home, `/es/docs/install.md`),
// and `/llms.txt` and `/llms-full.txt` (and `/es/llms.txt`, `/es/llms-full.txt` in each other
// language). Kept like pages, in publish's cache, under the docs kind's tag in the reader's language
// and the default one, so publishing, unpublishing, rolling back, moving or deleting a doc clears
// them at once; the not-found answer is never kept.
import {
  ALL_PAGES,
  cachedOutput,
  groupTag,
  kindTag,
  localePath,
  PAGE_CACHE_CONTROL,
  PAGE_SECONDS,
  type PageEntry,
  pageStore,
  quietly,
  type RenderedPage,
  singleFlight,
  siteLocales,
  splitLocale,
} from '@buffcore/publish';
import type {
  App,
  Ctx,
  PageAnswer,
  PageApp,
  PageDef,
  PageRedirect,
  PageRequest,
} from '@buffcore/server';
import { DOC_KIND, DOCS_PREFIX } from '../kind/index.ts';
import { llmsFull, llmsText } from './list.ts';
import { docAt } from './read.ts';

export const MD = '.md';
export const LLMS_PATH = '/llms.txt';
export const LLMS_FULL_PATH = '/llms-full.txt';

/** The tags a Markdown output carries: the docs of the reader's language and the default one. */
function docsTags(app: App, locale: string): string[] {
  const { fallback } = siteLocales(app);
  return [...new Set([kindTag(locale, DOC_KIND), kindTag(fallback, DOC_KIND)])];
}

/** Text that is no page: 404, never kept. */
function missing(ctx: Ctx, locale: string): RenderedPage {
  return {
    status: 404,
    html: `${ctx.app.i18n.forLocale(locale)('docs.llms.notFound')}\n`,
    type: 'text/plain',
    headers: { 'cache-control': 'no-store', 'content-language': locale },
    cacheable: false,
    tags: [],
  };
}

/** `/docs/<path>.md`: the live doc at the path without `.md`, as Markdown. */
export async function markdownPage(request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  const path = request.path.slice(0, -MD.length);
  const { locale } = splitLocale(ctx.app, path);
  const key = `llms:${locale}:${request.path}`;
  const render = async (): Promise<PageRedirect | RenderedPage> => {
    const found = await docAt(ctx, { path, canonical: request.canonical });
    if (found.type === 'redirect') return { redirect: `${found.to}${MD}`, status: 301 };
    if (found.type === 'not_found') return missing(ctx, locale);
    return {
      status: 200,
      html: found.markdown,
      type: 'text/markdown',
      headers: { 'content-language': found.locale, 'x-robots-tag': 'noindex' },
      cacheable: true,
      tags: [groupTag(found.root)],
    };
  };
  return cachedOutput(ctx, key, docsTags(ctx.app, locale), render, request);
}

/** What builds each list: one object, so a test can hold a build. */
export const listBuilders = { txt: llmsText, full: llmsFull };

/**
 * `llms.txt` or `llms-full.txt` in `locale`: kept, else built once for concurrent misses. Only the
 * build keeps its answer, with the cache's stamp read inside it, as the sitemap does: a reader who
 * joins a build after a change can't keep the older list.
 */
const listPage =
  (locale: string, file: 'txt' | 'full') =>
  async (_request: PageRequest, ctx: Ctx): Promise<PageAnswer> => {
    const key = `llms:${locale}:${file}`;
    const store = pageStore(ctx.app);
    const kept = await quietly(ctx, () => store.get(key));
    if (kept?.entry) return kept.entry;
    const entry = (html: string): PageEntry => ({
      status: 200,
      html,
      type: 'text/plain',
      headers: { 'content-language': locale, 'cache-control': PAGE_CACHE_CONTROL },
    });
    const html = await singleFlight(ctx.app, key, async () => {
      const read = await quietly(ctx, () => store.get(key));
      const text = await listBuilders[file](ctx, locale);
      if (read) {
        const tags = [ALL_PAGES, ...docsTags(ctx.app, locale)];
        await quietly(ctx, () => store.set(key, entry(text), tags, PAGE_SECONDS, read.stamp));
      }
      return text;
    });
    return entry(html);
  };

/**
 * Docs' record pages with their Markdown beside them: a path under a docs prefix ending in `.md`
 * is the Markdown, any other the page. The docs home's Markdown is its own exact path (`/docs.md`).
 */
export function markdownPages(pages: readonly PageDef[], app: PageApp): PageDef[] {
  const wrapped = pages.map((page) =>
    page.path.endsWith('/*')
      ? {
          path: page.path,
          handler: (request: PageRequest, ctx: Ctx) =>
            request.path.endsWith(MD) ? markdownPage(request, ctx) : page.handler(request, ctx),
        }
      : page,
  );
  const homes = siteLocales(app).all.map((locale) => ({
    path: `${localePath(app as App, locale, DOCS_PREFIX)}${MD}`.toLowerCase(),
    handler: markdownPage,
  }));
  return [...wrapped, ...homes];
}

/** `/llms.txt` and `/llms-full.txt` in the default language, under each other's prefix too. */
export function llmsPages(app: PageApp): PageDef[] {
  return siteLocales(app).all.flatMap((locale) => [
    {
      path: localePath(app as App, locale, LLMS_PATH).toLowerCase(),
      handler: listPage(locale, 'txt'),
    },
    {
      path: localePath(app as App, locale, LLMS_FULL_PATH).toLowerCase(),
      handler: listPage(locale, 'full'),
    },
  ]);
}
