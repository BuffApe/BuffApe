// `/sitemap.xml`, its files and `/robots.txt` at the page door. Only `/sitemap.xml` and
// `/sitemaps/<n>.xml` are read at all. The sitemap is built once into the page cache, the index
// and every file together, with the number of files, under every listed kind's tag in every
// language, so a publish, unpublish, roll back or delete clears it; concurrent misses wait for one
// build. A file the kept count says doesn't exist is 404 without a build. Development keeps it
// too: a publish clears it there as anywhere.
import type { Ctx, PageAnswer, PageDef, PageRequest } from '@buffcore/server';
import { PAGE_CACHE_CONTROL, PAGE_SECONDS, pageStore, quietly } from '../cache/cache.ts';
import type { PageEntry } from '../cache/redis-store.ts';
import { singleFlight } from '../cache/single-flight.ts';
import { ALL_PAGES, kindTag } from '../cache/tags.ts';
import { absolute, siteLocales } from '../render/locales.ts';
import {
  listedKinds,
  SITEMAP_URLS,
  type SitemapChange,
  sitemapEntries,
  sitemapFiles,
} from './sitemap.ts';

const NOT_FOUND: PageAnswer = {
  status: 404,
  html: 'Not found',
  type: 'text/plain',
  headers: { 'cache-control': 'no-store' },
};

const xml = (html: string): PageEntry => ({
  status: 200,
  html,
  type: 'application/xml',
  headers: { 'cache-control': PAGE_CACHE_CONTROL },
});

const ROOT = '/sitemap.xml';
const FILE = /^\/sitemaps\/([1-9]\d{0,5})\.xml$/;
const keyOf = (path: string) => `sitemap:*:${path}`;
/** How many files the index lists (0 with no index), kept beside them. */
const COUNT = 'sitemap:*:count';

/** Build every file and keep them all, then their count; another build waiting shares this one. */
function build(ctx: Ctx): Promise<Map<string, string>> {
  const { app } = ctx;
  return singleFlight(app, 'sitemap', async () => {
    const store = pageStore(app);
    const read = await quietly(ctx, () => store.get(COUNT));
    const change: SitemapChange = { next: null };
    const entries = await sitemapEntries(app, ctx.em, change);
    const { count, files } = sitemapFiles(app, entries, SITEMAP_URLS);
    // Kept no longer than the soonest start or end of a gated record (`pageGates`).
    const left = change.next ? Math.floor((change.next.getTime() - Date.now()) / 1000) : Infinity;
    const seconds = Math.max(1, Math.min(PAGE_SECONDS, left));
    if (read) {
      const tags = [
        ALL_PAGES,
        ...siteLocales(app).all.flatMap((l) => listedKinds(app).map((k) => kindTag(l, k))),
      ];
      const keep = (key: string, entry: PageEntry) =>
        quietly(ctx, () => store.set(key, entry, tags, seconds, read.stamp));
      for (const [path, body] of files) await keep(keyOf(path), xml(body));
      await keep(COUNT, { status: 200, html: String(count), headers: {} });
    }
    return files;
  });
}

/** The page door's handler for the sitemap and its files. */
export async function sitemapPage(request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  const { path } = request;
  const n = Number(FILE.exec(path)?.[1] ?? 0);
  if (!request.canonical || (path !== ROOT && !n)) return NOT_FOUND;
  const store = pageStore(ctx.app);
  const kept = await quietly(ctx, () => store.get(keyOf(path)));
  if (kept?.entry) return kept.entry;
  if (n) {
    const count = await quietly(ctx, () => store.get(COUNT));
    if (count?.entry && n > Number(count.entry.html)) return NOT_FOUND;
  }
  const body = (await build(ctx)).get(path);
  return body === undefined ? NOT_FOUND : xml(body);
}

/** `/robots.txt`: every crawler welcome, and where the sitemap is. A product override comes later. */
export async function robotsPage(_request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  return {
    status: 200,
    html: `User-agent: *\nAllow: /\n\nSitemap: ${absolute(ctx.app, ROOT)}\n`,
    type: 'text/plain',
    headers: { 'cache-control': 'public, max-age=3600' },
  };
}

/** Publish's own public paths for search engines. */
export const sitemapPages: PageDef[] = [
  { path: ROOT, handler: sitemapPage },
  { path: '/sitemaps/*', handler: sitemapPage },
  { path: '/robots.txt', handler: robotsPage },
];
