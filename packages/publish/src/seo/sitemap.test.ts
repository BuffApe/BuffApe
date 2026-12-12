// @vitest-environment node
// CT21: `/sitemap.xml` lists only live paths (never a draft, a scheduled draft, a record taken
// down or an unlisted kind), with each language's URL, its alternates and the day it went live;
// it is kept like pages and cleared by a publish; past the limit it is an index, built once with
// its files; a path that is no file reads nothing; robots.txt points to it.

import type { TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pageStore } from '../cache/cache.ts';
import { clearAllPages } from '../cache/purge.ts';
import { unpublishRecord } from '../records/publish.ts';
import { scheduleRecord } from '../records/schedule.ts';
import { type SitemapEntry, sitemapEntries, sitemapFiles } from './sitemap.ts';
import { createApp, draft, live, owner, visit } from './test-app.ts';

const ORIGIN = 'http://localhost:4301';

// Builds are counted, and the limit can be lowered, through the module the handler reads.
const limit = vi.hoisted(() => ({ value: 50_000 }));
vi.mock('./sitemap.ts', async (real) => {
  const actual = await real<typeof import('./sitemap.ts')>();
  return {
    ...actual,
    sitemapEntries: vi.fn(actual.sitemapEntries),
    get SITEMAP_URLS() {
      return limit.value;
    },
  };
});
const built = vi.mocked(sitemapEntries);

describe('the sitemap', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());
  const owned = () => t.app.ctx({ actor: owner });

  it('lists live records of listed kinds only, in each language, with alternates', async () => {
    const start = await live(t, 'doc', '/docs/start');
    await live(t, 'doc', '/docs/empezar', { locale: 'es', sourceItemId: start });
    await live(t, 'post', '/blog/hello');
    await live(t, 'page', '/about/team');
    await draft(t, 'doc', '/docs/draft-only');
    const later = await draft(t, 'doc', '/docs/later');
    await scheduleRecord(owned(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await unpublishRecord(owned(), await live(t, 'doc', '/docs/taken-down'));

    const res = await visit(t, '/sitemap.xml');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
    const xml = res.body;
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    expect(locs).toEqual([
      `${ORIGIN}/blog/hello`,
      `${ORIGIN}/docs/start`,
      `${ORIGIN}/es/docs/empezar`,
    ]);
    for (const gone of ['draft-only', 'later', 'taken-down', 'about/team']) {
      expect(xml).not.toContain(gone);
    }
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="es" href="${ORIGIN}/es/docs/empezar"/>`,
    );
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/docs/start"/>`,
    );
    expect(xml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    // The post has no translation: no alternates of its own.
    expect(xml).toMatch(/<url><loc>[^<]+\/blog\/hello<\/loc><lastmod>[^<]+<\/lastmod><\/url>/);
  });

  it('is kept, and a publish clears it', async () => {
    const before = (await visit(t, '/sitemap.xml')).body;
    expect((await visit(t, '/sitemap.xml')).body).toBe(before);
    const kept = await pageStore(t.app).get('sitemap:*:/sitemap.xml');
    expect(kept.entry).toMatchObject({ html: before, type: 'application/xml' });
    await live(t, 'doc', '/docs/fresh');
    expect((await visit(t, '/sitemap.xml')).body).toContain(`${ORIGIN}/docs/fresh`);
  });

  it('points robots.txt at the sitemap', async () => {
    const res = await visit(t, '/robots.txt');
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.body).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  });

  it('becomes an index of files past the limit', () => {
    const entries: SitemapEntry[] = Array.from({ length: 5 }, (_, i) => ({
      loc: `${ORIGIN}/docs/p${i}`,
      lastmod: null,
      alternates: [],
    }));
    const { count, files } = sitemapFiles(t.app, entries, 2);
    expect(count).toBe(3);
    const index = files.get('/sitemap.xml') as string;
    expect(index).toContain('<sitemapindex');
    expect([...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/sitemaps/1.xml`,
      `${ORIGIN}/sitemaps/2.xml`,
      `${ORIGIN}/sitemaps/3.xml`,
    ]);
    expect(files.get('/sitemaps/3.xml')).toContain('/docs/p4</loc>');
    expect(files.get('/sitemaps/3.xml')).not.toContain('/docs/p3<');
    expect([...files.keys()]).toHaveLength(4);
    const one = sitemapFiles(t.app, entries);
    expect([one.count, [...one.files.keys()]]).toEqual([0, ['/sitemap.xml']]);
  });

  it('reads nothing for a path that is no sitemap file', async () => {
    const read = vi.spyOn(pageStore(t.app), 'get');
    built.mockClear();
    for (const path of [
      '/sitemaps/x',
      '/sitemaps/0.xml',
      '/sitemaps/01.xml',
      '/sitemaps/1.xml.gz',
      '/sitemaps/./x',
    ]) {
      expect((await visit(t, path)).statusCode, path).toBe(404);
    }
    expect([read.mock.calls.length, built.mock.calls.length]).toEqual([0, 0]);
    read.mockRestore();
  });

  it('builds once for concurrent first requests, files and index together', async () => {
    limit.value = 2;
    try {
      await clearAllPages(t.app);
      built.mockClear();
      const answers = await Promise.all(
        [
          '/sitemap.xml',
          '/sitemaps/1.xml',
          '/sitemaps/2.xml',
          '/sitemap.xml',
          '/sitemaps/1.xml',
        ].map((path) => visit(t, path)),
      );
      expect(answers.map((a) => a.statusCode)).toEqual([200, 200, 200, 200, 200]);
      expect(answers[0]?.body).toContain('<sitemapindex');
      expect(built).toHaveBeenCalledTimes(1);
      // Four live URLs, two a file. Every file was kept: reading one again, or one past the
      // count, builds nothing.
      expect((await visit(t, '/sitemaps/2.xml')).body).toContain('<urlset');
      for (const path of ['/sitemaps/3.xml', '/sitemaps/99.xml']) {
        expect((await visit(t, path)).statusCode, path).toBe(404);
      }
      expect(built).toHaveBeenCalledTimes(1);
      // A file the count lists but the cache lost is built again, once.
      await t.app.redis.del(
        `${t.app.keyPrefix}content:${t.app.env.APE_RELEASE}:sitemap:*:/sitemaps/1.xml`,
      );
      expect((await visit(t, '/sitemaps/1.xml')).statusCode).toBe(200);
      expect(built).toHaveBeenCalledTimes(2);
    } finally {
      limit.value = 50_000;
      await clearAllPages(t.app);
    }
  });

  it('answers 404 for a file past the count without building', async () => {
    // With nothing kept, one build finds no such file.
    await clearAllPages(t.app);
    built.mockClear();
    expect((await visit(t, '/sitemaps/9.xml')).statusCode).toBe(404);
    await clearAllPages(t.app);
    built.mockClear();
    expect((await visit(t, '/sitemap.xml')).statusCode).toBe(200);
    expect((await visit(t, '/sitemaps/1.xml')).statusCode).toBe(404);
    expect(built).toHaveBeenCalledTimes(1);
  });
});
