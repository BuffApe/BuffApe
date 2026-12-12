// @vitest-environment node
// Docs search end to end, on Postgres: a published doc is found by a word in its body (nested
// blocks included), in English and in Spanish with its own word forms, and right to left in Arabic;
// a reader finds the default language's docs their language lacks, at their path; a draft, a
// scheduled doc, a doc taken down and a live doc's newer draft never match; a title holding markup
// comes back as text; the results page works without JavaScript.

import type { TestApp } from '@buffcore/modules/testing';
import {
  createRecord,
  publishRecord,
  scheduleRecord,
  unpublishRecord,
  updateRecord,
} from '@buffcore/publish';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOC_KIND } from '../kind/index.ts';
import { block, createApp, liveDoc, owner, saveDoc } from '../test-app.ts';
import { MAX_RESULTS, parts, readQuery, type SearchResult, searchDocs } from './query.ts';
import { bySection } from './results.ts';

const para = (text: string) => block('paragraph', { text });
const XSS = '<img src=x onerror=alert(1)>';

/** A result as one line: section, title with [matches], path, language, snippet. */
const line = (r: SearchResult) => {
  const show = (p: SearchResult['title']) => p.map((x) => (x.match ? `[${x.text}]` : x.text));
  return `${r.section} | ${show(r.title).join('')} | ${r.path} ${r.locale} | ${show(r.snippet).join('')}`;
};

describe('docs search', () => {
  let t: TestApp;
  let beforeAny: SearchResult[] = [];
  const ctx = () => t.app.ctx({ actor: owner });
  // Each ask from its own address, clear of the per-address limit (tested in `guard.test.ts`).
  let asks = 0;
  const get = (url: string) => {
    asks += 1;
    const remoteAddress = `192.0.2.${(asks % 250) + 1}`;
    return t.server.inject({ method: 'GET', url, remoteAddress });
  };
  const json = async (q: string, locale = 'en') => {
    const res = await get(`/docs/search.json?q=${encodeURIComponent(q)}&locale=${locale}`);
    return {
      res,
      body: res.json() as { locale: string; summary: string; results: SearchResult[] },
    };
  };
  const found = async (q: string, locale = 'en') => (await searchDocs(ctx(), q, locale)).map(line);

  beforeAll(async () => {
    t = await createApp();
    beforeAny = await searchDocs(ctx(), 'start', 'en');
    await liveDoc(t, '/docs', [para('Start here.')], { title: 'Guides' });
    const hooks = await liveDoc(
      t,
      '/docs/webhooks',
      [para('A **webhook** tells your other [tools](/docs/tools) when work changes.')],
      { title: 'Webhooks' },
    );
    await liveDoc(t, '/docs/webhooks', [para('Un webhook avisa a tus herramientas.')], {
      title: 'Webhooks ES',
      locale: 'es',
      sourceItemId: hooks,
    });
    const install = await liveDoc(
      t,
      '/docs/install',
      [
        para('Then connect a webhook so your tools hear about it.'),
        block('docs.steps', { steps: [{ title: 'Download', text: 'Fetch the quokka binary.' }] }),
      ],
      { title: 'Install the CLI' },
    );
    await liveDoc(t, '/docs/api', [para('The API.')], { title: 'API' });
    // A doc in a sidebar group: its result names the group.
    const keys = await createRecord(ctx(), {
      kind: DOC_KIND,
      locale: 'en',
      content: { title: 'Keys', path: '/docs/api/keys', fields: { group: 'Reference' }, body: [] },
    });
    await publishRecord(ctx(), keys.itemId, {
      versionId: keys.versionId,
      revision: keys.revision as string,
    });
    await liveDoc(t, '/docs/api/hooks', [para('POST /v1/webhooks with the address.')], {
      title: 'Create a webhook',
    });
    await liveDoc(t, '/docs/unsafe', [para('An xsstest page.')], { title: XSS });
    await liveDoc(t, '/docs/stars', [para('A *starword* page.')], { title: 'Run `ape` *now*' });
    await liveDoc(t, '/docs/marhaba', [para('مرحبا بكم في الدليل')], {
      title: 'الدليل',
      locale: 'ar',
    });
    // Never public: a draft, a scheduled doc, a doc taken down, and a live doc's newer draft.
    await saveDoc(t, '/docs/draft', [para('A secretdraft page.')]);
    const later = await saveDoc(t, '/docs/later', [para('A scheduledword page.')]);
    await scheduleRecord(ctx(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const gone = await liveDoc(t, '/docs/gone', [para('A takendown page.')]);
    await unpublishRecord(ctx(), gone);
    await updateRecord(ctx(), install, {
      content: { body: [para('An unreleasedword in the next draft.')] },
      baseVersionId: null,
      revision: null,
    });
  });
  afterAll(() => t?.close());

  it('finds a published doc by a word in its body, grouped by tab, matches marked', async () => {
    // Title matches weigh most; the snippet is the body around the words, Markdown left out.
    expect(await found('webhook')).toEqual([
      'Guides | [Webhooks] | /docs/webhooks en | A [webhook] tells your other tools when work changes.',
      'API | Create a [webhook] | /docs/api/hooks en | POST /v1/webhooks with the address.',
      'Guides | Install the CLI | /docs/install en | [webhook] so your tools hear about it. Fetch the quokka binary. Download',
    ]);
    expect((await searchDocs(ctx(), 'keys', 'en'))[0]).toMatchObject({
      section: 'API',
      group: 'Reference',
      path: '/docs/api/keys',
      snippet: [],
    });
    // Text inside a block's nested settings is searched too.
    expect(await found('quokka')).toHaveLength(1);
    const { res, body } = await json('webhook');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(body.summary).toBe('3 results');
    expect(bySection(body.results).map(([s, list]) => `${s} ${list.length}`)).toEqual([
      'Guides 2',
      'API 1',
    ]);
    expect(body.results[1]).toMatchObject({ section: 'API', group: null, locale: 'en' });
  });

  it('never finds a draft, a scheduled doc, a doc taken down or a newer draft text', async () => {
    for (const word of ['secretdraft', 'scheduledword', 'takendown', 'unreleasedword']) {
      expect(await found(word), word).toEqual([]);
      expect((await json(word)).body).toMatchObject({ summary: 'No docs match your search.' });
    }
  });

  it('searches in the reader language, with the docs their language lacks', async () => {
    // Spanish word forms: "herramienta" finds "herramientas".
    expect(await found('herramienta', 'es')).toEqual([
      'Guides | Webhooks ES | /es/docs/webhooks es | Un webhook avisa a tus [herramientas].',
    ]);
    // An English doc Spanish lacks is found at its Spanish path, marked as English.
    expect(await found('quokka', 'es')).toEqual([
      'Guides | Install the CLI | /es/docs/install en | webhook so your tools hear about it. Fetch the [quokka] binary. Download',
    ]);
    const { body } = await json('webhook', 'es');
    expect(body.locale).toBe('es');
    expect(body.summary).toBe('3 resultados');
    // Right to left: Arabic docs, and English ones Arabic lacks; a language not served is English.
    expect(await found('مرحبا', 'ar')).toEqual([
      'Guides | الدليل | /ar/docs/marhaba ar | [مرحبا] بكم في الدليل',
    ]);
    expect((await json('quokka', 'ar')).body.results[0]?.path).toBe('/ar/docs/install');
    expect((await json('quokka', 'xx')).body.locale).toBe('en');
    const bare = (await get('/docs/search.json')).json();
    expect(bare).toEqual({ locale: 'en', summary: 'No docs match your search.', results: [] });
  });

  it('answers a title holding markup as text', async () => {
    const { res, body } = await json('xsstest');
    expect(body.results[0]?.title).toEqual([{ text: XSS }]);
    // JSON, never sniffed as HTML; the dialog makes text nodes of it.
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    const page = (await get('/docs/search?q=xsstest')).body;
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(page).not.toContain('<img src=x');
    // A title is plain text, kept as written; the body's Markdown marks are left out.
    expect((await json('starword')).body.results[0]).toMatchObject({
      title: [{ text: 'Run `ape` *now*' }],
      snippet: [{ text: 'A ' }, { text: 'starword', match: true }, { text: ' page.' }],
    });
  });

  it('drops control characters from the query', async () => {
    const { res, body } = await json('xss\u0000test');
    expect([res.statusCode, body.results.length]).toEqual([200, 0]);
    expect((await json('\u0000xsstest\u007f')).body.results).toHaveLength(1);
    const page = await get('/docs/search?q=a%00b');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('value="a b"');
    expect(readQuery('a\u0000b\u001fc')).toBe('a b c');
  });

  it('refuses publishing a doc at a path search answers', async () => {
    const made = await saveDoc(t, '/docs/search', [para('Taken.')]);
    const publish = publishRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    await expect(publish).rejects.toMatchObject({
      code: 'publish_refused',
      messageKey: 'docs.search.pathTaken',
    });
  });

  it('serves the results page without JavaScript, in every language and right to left', async () => {
    const res = await get('/docs/search?q=webhook');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-robots-tag']).toBe('noindex');
    const page = res.body;
    // Not for search engines: `noindex` in the head, and no canonical link.
    expect(page).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(page).not.toContain('rel="canonical"');
    expect(page).toContain('<title>Search · Handbook</title>');
    expect(page).toContain('action="/docs/search"><input type="search" name="q" value="webhook"');
    expect(page).toContain('<p class="pp-muted" role="status">3 results</p>');
    expect(page).toContain(
      '<a class="dc-hit" href="/docs/webhooks"><span class="dc-hit-main"><span class="dc-hit-title"><mark>Webhooks</mark></span>',
    );
    expect(page).toContain('<script src="/docs/search.js" defer data-json="/docs/search.json"');
    const es = (await get('/es/docs/search?q=quokka')).body;
    expect(es).toContain('<html lang="es" dir="ltr"');
    expect(es).toContain('<a class="dc-hit" href="/es/docs/install" lang="en" dir="auto">');
    expect(es).toContain('action="/es/docs/search"');
    const ar = (await get('/ar/docs/search?q=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7')).body;
    expect(ar).toContain('<html lang="ar" dir="rtl"');
    expect(ar).toContain('href="/ar/docs/marhaba"');
    const empty = (await get('/docs/search')).body;
    expect(empty).toContain('Type a word to search every page of the docs.');
    expect(empty).not.toContain('role="status"');
  });

  it('serves its script, and points every docs page search box at the results page', async () => {
    const script = await get('/docs/search.js');
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(script.body).toContain("document.querySelectorAll('form.pp-search')");
    const page = (await get('/es/docs/webhooks')).body;
    expect(page).toContain(
      '<form class="pp-search" role="search" method="get" action="/es/docs/search">',
    );
    expect(page).toContain('data-locale="es" data-label="Buscar en la documentación"');
  });

  it('reads at most 100 characters and answers at most 10 results', async () => {
    expect(readQuery(`  ${'a'.repeat(150)}  `)).toHaveLength(100);
    expect(await found('   ')).toEqual([]);
    expect(MAX_RESULTS).toBe(10);
    for (let i = 0; i < 11; i++) await liveDoc(t, `/docs/many-${i}`, [para('A manyword page.')]);
    expect(await found('manyword')).toHaveLength(10);
  });

  it('reads a headline into parts, a stray mark kept as text', () => {
    expect(parts('a \u0001b\u0002 c')).toEqual([
      { text: 'a ' },
      { text: 'b', match: true },
      { text: ' c' },
    ]);
    expect(parts('\u0001x')).toEqual([{ text: 'x' }]);
    expect(parts('')).toEqual([]);
  });

  it('finds nothing on a site with no live docs', () => {
    expect(beforeAny).toEqual([]);
  });
});
