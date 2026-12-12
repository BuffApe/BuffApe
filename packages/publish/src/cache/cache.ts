// Public pages kept once rendered (contract 3), so the next reader gets them without a render.
// Keyed by release, language and path: the theme's light and dark are CSS only (the page follows
// the device's setting), so one page serves both; pages are signed out, so nothing is anyone's.
import type { App, Ctx, PageAnswer, PageHtml, PageRedirect, PageRequest } from '@buffcore/server';
import { splitLocale } from '../render/locales.ts';
import type { RenderedPage } from '../render/page.ts';
import { type PageStore, redisPageStore } from './redis-store.ts';
import { singleFlight } from './single-flight.ts';
import { ALL_PAGES, pathTag } from './tags.ts';

/** How long a page is kept: a change clears it at once; this only bounds what is missed. */
export const PAGE_SECONDS = 10 * 60;

/**
 * What browsers and any cache in front (Caddy keeps none) are told. The door gives a handler no
 * request headers, so there is no `If-None-Match` to answer with a 304: a page may be reused for a
 * minute and shown while it is fetched again for five more. The not-found page is never kept,
 * here or anywhere, so a path that goes live shows at once and random paths fill nothing.
 */
export const PAGE_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
export const NOT_FOUND_CACHE_CONTROL = 'no-store';

const stores = new WeakMap<App, PageStore>();

/** The app's store: its Redis (BuffCore requires one), under `<prefix>content:<release>:`. */
export function pageStore(app: App): PageStore {
  const found = stores.get(app);
  if (found) return found;
  const store = redisPageStore(app.redis, `${app.keyPrefix}content:${app.env.APE_RELEASE}:`);
  stores.set(app, store);
  return store;
}

/** A store's failure never fails a page: the page is rendered and sent without being kept. */
export async function quietly<T>(ctx: Ctx, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    ctx.log.warn({ err: error }, 'page cache unavailable');
    return null;
  }
}

/** A public page with its cache headers; a redirect and a preview go as they are. */
function sendable(answer: PageRedirect | RenderedPage): PageAnswer {
  if ('redirect' in answer) return answer;
  const { cacheable, tags: _tags, until: _until, ...page } = answer;
  if (!cacheable) return page;
  const control = page.status === 200 ? PAGE_CACHE_CONTROL : NOT_FOUND_CACHE_CONTROL;
  return { ...page, headers: { ...page.headers, 'cache-control': control } };
}

/**
 * Answer a public path from the store, or render it and keep it. Only a canonical path is read
 * (any other is redirected), and only a page marked `cacheable` with status 200 is kept: never a
 * preview, a redirect, the not-found page or a failure. Development renders every time, so a
 * code change shows at once.
 */
export function cachedPage(
  request: PageRequest,
  ctx: Ctx,
  render: () => Promise<PageRedirect | RenderedPage>,
): Promise<PageAnswer> {
  const { locale, path } = splitLocale(ctx.app, request.path);
  return cachedOutput(ctx, `page:${locale}:${path}`, [pathTag(locale, path)], render, request);
}

/**
 * Another output kept like pages (contract 3's keys: `sitemap:*:/sitemap.xml`), under its own key
 * and tags beside `ALL_PAGES` and the answer's own, so a change clears it with the pages.
 */
export async function cachedOutput(
  ctx: Ctx,
  key: string,
  tags: readonly string[],
  render: () => Promise<PageRedirect | RenderedPage>,
  request: Pick<PageRequest, 'canonical'> = { canonical: true },
): Promise<PageAnswer> {
  if (!request.canonical || ctx.app.env.APE_ENV === 'development') return sendable(await render());
  const store = pageStore(ctx.app);
  const read = await quietly(ctx, () => store.get(key));
  if (read?.entry) return read.entry;
  const answer = await render();
  const page = sendable(answer);
  if (!read || 'redirect' in answer || !answer.cacheable || answer.status !== 200) return page;
  // A page whose record leaves its window (`pageGates`) is kept no longer than that.
  const left = answer.until ? Math.floor((answer.until.getTime() - Date.now()) / 1000) : Infinity;
  const seconds = Math.min(PAGE_SECONDS, left);
  if (seconds < 1) return page;
  const kept = [ALL_PAGES, ...tags, ...answer.tags];
  const { status, html, headers = {}, type } = page as PageHtml;
  const entry = { status, html, headers, ...(type ? { type } : {}) };
  await quietly(ctx, () => store.set(key, entry, kept, seconds, read.stamp));
  return page;
}

/**
 * A yes-or-no answer kept beside pages (a medium's "is a live page using it"), under `ALL_PAGES`
 * and `tags`, so the changes that clear pages clear it too. A yes is kept as long as a page, a no
 * for `noSeconds` only, either no later than the answer's `until` (a window's edge), and
 * concurrent misses ask once. A Redis that fails is asked through. Development keeps it too: a
 * change clears it there as anywhere.
 */
export async function cachedFact(
  ctx: Ctx,
  key: string,
  tags: readonly string[],
  noSeconds: number,
  ask: () => Promise<{ yes: boolean; until: Date | null }>,
): Promise<boolean> {
  const store = pageStore(ctx.app);
  const read = await quietly(ctx, () => store.get(key));
  if (read?.entry) return read.entry.status === 200;
  // Concurrent misses for one key wait for one answer.
  return singleFlight(ctx.app, key, async () => {
    const { yes, until } = await ask();
    const left = until ? Math.floor((until.getTime() - Date.now()) / 1000) : Infinity;
    const seconds = Math.min(yes ? PAGE_SECONDS : noSeconds, left);
    if (read && seconds >= 1) {
      const entry = { status: yes ? 200 : 404, html: '', headers: {} };
      await quietly(ctx, () => store.set(key, entry, [ALL_PAGES, ...tags], seconds, read.stamp));
    }
    return yes;
  });
}
