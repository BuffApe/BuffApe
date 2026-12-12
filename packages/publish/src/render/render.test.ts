// @vitest-environment node
// Public pages through the page door: a doc, a post and a page as HTML with no script, in both
// themes and in two languages (one right to left); drafts never public, previews `noindex`;
// moved paths, unknown paths and missing translations (rendered in place); a block the release lacks; hreflang.

import { ContentItem, ContentVersion } from '@buffcore/modules/content';
import type { TestApp } from '@buffcore/modules/testing';
import type { Ctx } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishRecord, unpublishRecord } from '../records/publish.ts';
import { scheduleRecord } from '../records/schedule.ts';
import { createRecord, updateRecord } from '../records/write.ts';
import { renderBody } from './blocks.ts';
import { html } from './html.ts';
import { notFoundInput, recordInput } from './input.ts';
import { answerPath, previewRecord, renderFramed, renderPage } from './page.ts';
import { resolvePath } from './resolve.ts';
import { createApp, live, NO_URL, owner, searchScript, THEME_CSS } from './test-app.ts';

const heading = (text: string, level = 2) => ({
  type: 'heading',
  version: 1,
  settings: { level, text },
});
const para = (text: string) => ({ type: 'paragraph', version: 1, settings: { text } });

describe('public pages', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const ctx = (): Ctx => t.app.ctx();
  const request = (path: string) => ({
    method: 'GET' as const,
    path,
    canonical: true,
    query: new URLSearchParams(),
  });

  beforeAll(async () => {
    t = await createApp();
    const start = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: {
        path: '/docs/start',
        title: 'Start here',
        summary: 'The first steps.',
        body: [
          heading('Install it'),
          para('Run **this** and `ape dev`.'),
          heading('Next'),
          para('Read on.'),
        ],
      },
    });
    await live(t, {
      kind: 'doc',
      locale: 'ar',
      sourceItemId: start,
      content: { path: '/docs/start', title: 'ابدأ هنا', body: [para('أهلا')] },
    });
    await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/install', title: 'Install' },
    });
    await live(t, {
      kind: 'post',
      locale: 'en',
      content: {
        path: '/blog/hello',
        title: 'Hello',
        fields: { author: 'Ana', topics: ['News', 'Release'] },
        body: [para('A post.')],
      },
    });
    await live(t, {
      kind: 'page',
      locale: 'en',
      content: {
        path: '/about/us',
        title: 'About us',
        body: [heading('Who'), para('We.'), heading('Why'), para('Because.')],
      },
    });
  });
  afterAll(() => t?.close());

  it('renders a doc as HTML with no script: frame, sidebar, tabs, on this page, previous and next', async () => {
    const res = await get('/docs/start');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    const html = res.body;
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('<title>Start here · Pages</title>');
    expect(html).toContain('<meta name="description" content="The first steps.">');
    expect(html).toContain('class="pp-banner"');
    expect(html).toMatch(/class="pp-tabs"[^>]*>.*aria-current="page"[^>]*>Guides</);
    expect(html).toMatch(/<a class="" href="\/docs\/start" aria-current="page"/);
    expect(html).toContain('<h2 id="install-it">Install it</h2>');
    expect(html).toContain('<p>Run <strong>this</strong> and <code>ape dev</code>.</p>');
    expect(html).toContain('href="#install-it"');
    expect(html).toMatch(/<a href="\/docs\/install" rel="next">.*Install/);
    // A phone gets the sidebar and "On this page" as <details>: no JavaScript to read.
    expect(html).toMatch(/<details class="pp-side pp-only-phone"><summary>Menu<\/summary>/);
    expect(html).toMatch(/<details class="pp-toc pp-only-phone"><summary>On this page<\/summary>/);
    expect(html).toContain('<form class="pp-search" role="search"');
  });

  it('renders a post (byline, cover, topics) and a page (sections)', async () => {
    const post = (await get('/blog/hello')).body;
    expect(post).not.toMatch(/<script/i);
    expect(post).toContain('<strong translate="no">Ana</strong>');
    expect(post).toContain('class="pp-cover" aria-hidden="true"');
    expect(post).toContain('<li translate="no">News</li>');
    expect(post).toContain('<nav class="pp-only-wide" aria-label="Main">');
    const page = (await get('/about/us')).body;
    expect(page).not.toMatch(/<script/i);
    expect(page.match(/<section class="pp-section pp-body">/g)).toHaveLength(2);
  });

  it('renders a doc, a post and a page in both languages and both themes, with no script', async () => {
    const em = t.app.orm.em.fork();
    for (const [kind, path] of [
      ['post', '/blog/hello'],
      ['page', '/about/us'],
    ] as const) {
      const source = await resolvePath(t.app, em, request(path));
      if (source.type !== 'page') throw new Error('expected a page');
      await live(t, {
        kind,
        locale: 'ar',
        sourceItemId: source.live.item.id,
        content: { path, title: 'مرحبا', body: [para('نص')] },
      });
    }
    for (const path of ['/docs/start', '/blog/hello', '/about/us']) {
      for (const [url, lang, dir] of [
        [path, 'en', 'ltr'],
        [`/ar${path}`, 'ar', 'rtl'],
      ] as const) {
        for (const mode of ['light', 'dark'] as const) {
          const res = await answerPath(request(url), ctx(), { mode });
          const html = 'html' in res ? res.html : '';
          expect(html, url).toContain(`<html lang="${lang}" dir="${dir}" data-mode="${mode}">`);
          expect(html, url).not.toMatch(/<script/i);
          expect(html, url).toContain('<main id="main" class="pp-main">');
        }
      }
    }
  });

  it('draws both themes from the tokens: the device setting by default, or one mode', async () => {
    const res = await answerPath(request('/docs/start'), ctx());
    const device = 'html' in res ? res.html : '';
    expect(device).toContain(THEME_CSS.trim().split('\n')[0]);
    expect(device).toContain('prefers-color-scheme: dark');
    expect(device).toContain('<html lang="en" dir="ltr"><head>');
    const dark = await answerPath(request('/docs/start'), ctx(), { mode: 'dark' });
    expect('html' in dark && dark.html).toContain('<html lang="en" dir="ltr" data-mode="dark">');
    // The frame's styles name tokens only: no color of their own.
    expect(device.split(THEME_CSS.trim()).at(-1)).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
  });

  it('renders the Arabic variant right to left, in Arabic, with hreflang and canonical', async () => {
    const res = await get('/ar/docs/start');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-language']).toBe('ar');
    expect(res.body).toContain('<html lang="ar" dir="rtl">');
    expect(res.body).toContain('<link rel="canonical" href="http://localhost:4301/ar/docs/start">');
    const en = (await get('/docs/start')).body;
    expect(en).toContain('<link rel="canonical" href="http://localhost:4301/docs/start">');
    for (const html of [en, res.body]) {
      expect(html).toContain(
        '<link rel="alternate" hreflang="ar" href="http://localhost:4301/ar/docs/start">',
      );
      expect(html).toContain(
        '<link rel="alternate" hreflang="en" href="http://localhost:4301/docs/start">',
      );
      expect(html).toContain(
        '<link rel="alternate" hreflang="x-default" href="http://localhost:4301/docs/start">',
      );
    }
    // The language switch offers each language, the page's own where it has one.
    expect(en).toContain('href="/ar/docs/start" hreflang="ar" lang="ar"');
    expect(en).toContain('href="/es/docs/start" hreflang="es" lang="es"');
  });

  it('never renders a draft publicly; the preview token renders it with noindex, uncached', async () => {
    const draft = await createRecord(t.app.ctx({ actor: owner }), {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/secret', title: 'Secret plan', fields: {}, body: [para('Hidden')] },
    });
    const res = await get('/docs/secret');
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('Secret plan');
    // A live page with a newer draft shows the live version.
    const doc = await createRecord(t.app.ctx({ actor: owner }), {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/deploy', title: 'Deploy', fields: {}, body: [para('Live words')] },
    });
    await publishRecord(t.app.ctx({ actor: owner }), doc.itemId, {
      versionId: doc.versionId,
      revision: doc.revision as string,
    });
    await updateRecord(t.app.ctx({ actor: owner }), doc.itemId, {
      content: { body: [para('Draft words')] },
      baseVersionId: null,
      revision: null,
    });
    const shown = (await get('/docs/deploy')).body;
    expect(shown).toContain('Live words');
    expect(shown).not.toContain('Draft words');

    await expect(previewRecord(t.app.ctx({ actor: owner }), draft.itemId)).rejects.toMatchObject({
      code: 'not_found',
    });
    const actor = { ...owner, preview: {} };
    const preview = await previewRecord(t.app.ctx({ actor }), draft.itemId);
    expect(preview.html).toContain('Secret plan');
    expect(preview.html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(preview.html).not.toContain('rel="canonical"');
    expect(preview.html).toContain('class="pp-preview"');
    expect(preview.headers).toMatchObject({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
    });
    expect(preview.cacheable).toBe(false);
    const draftOfLive = await previewRecord(t.app.ctx({ actor }), doc.itemId);
    expect(draftOfLive.html).toContain('Draft words');
  });

  it('redirects a moved path and a non-canonical one', async () => {
    const made = await createRecord(t.app.ctx({ actor: owner }), {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/old-name', title: 'Moving', fields: {}, body: [] },
    });
    await publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const moved = await updateRecord(t.app.ctx({ actor: owner }), made.itemId, {
      content: { path: '/docs/new-name' },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
      versionId: moved.versionId,
      revision: moved.revision as string,
    });
    const res = await get('/docs/old-name');
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe('/docs/new-name');
    const slash = await get('/docs/new-name/');
    expect(slash.statusCode).toBe(301);
    expect(slash.headers.location).toBe('/docs/new-name');
  });

  it('answers an unknown path with the not-found page in the frame, status 404', async () => {
    const res = await get('/es/docs/nothing-here');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('<html lang="es" dir="ltr">');
    expect(res.body).toContain('No encontramos esa página');
    expect(res.body).toContain('class="pp-top"');
    expect(res.body).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(res.headers['x-robots-tag']).toBe('noindex');
  });

  it('renders a missing translation in place: the default language, its note, its canonical', async () => {
    const res = await get('/es/docs/install');
    expect(res.statusCode).toBe(200);
    expect(res.headers.location).toBeUndefined();
    const html = res.body;
    expect(html).toContain('<html lang="es" dir="ltr">');
    // Only the content is marked English: the note, labels and pager speak the reader's language.
    expect(html).toContain('<article class="pp-article"><header><p class="pp-note"');
    expect(html).toContain('<h1 class="pp-title" translate="no" lang="en" dir="ltr">Install</h1>');
    expect(html).toContain('<div class="pp-body" lang="en" dir="ltr">');
    expect(html).toContain('<details class="pp-side pp-only-phone"><summary>Menú</summary>');
    expect(html).toContain('<strong>Esta página está en inglés.</strong>');
    expect(html).toContain('<link rel="canonical" href="http://localhost:4301/docs/install">');
    // The Spanish menus mark this page as the one open.
    expect(html).toMatch(/href="\/es\/docs\/install" aria-current="page"/);
    // In Arabic, the English content keeps its own direction inside the right-to-left frame.
    const ar = (await get('/ar/docs/install')).body;
    expect(ar).toContain('<html lang="ar" dir="rtl">');
    expect(ar).toContain('lang="en" dir="ltr"');
    // A page in the asked language shows no note.
    const own = await resolvePath(t.app, t.app.orm.em.fork(), request('/ar/docs/start'));
    expect(own).toMatchObject({ type: 'page', locale: 'ar', live: { item: { locale: 'ar' } } });
    expect((await get('/ar/docs/start')).body).not.toContain('class="pp-note"');
  });

  it('serves the docs home at the prefix itself, in every language', async () => {
    await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs', title: 'Docs home' } });
    expect((await get('/docs')).body).toContain('Docs home');
    const es = await get('/es/docs');
    expect(es.statusCode).toBe(200);
    expect(es.body).toContain('Docs home');
  });

  it('renders a block the release lacks, or one not at its version, as nothing, and the page', async () => {
    const id = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/mixed', title: 'Mixed', body: [para('Before'), para('After')] },
    });
    const em = t.app.orm.em.fork();
    const item = await em.findOneOrFail(ContentItem, { id });
    const version = await em.findOneOrFail(ContentVersion, { id: item.liveVersionId as string });
    const content = version.content as { body: unknown[] };
    await em.nativeUpdate(
      ContentVersion,
      { id: version.id },
      {
        content: {
          ...content,
          body: [
            para('Before'),
            { type: 'gone.widget', version: 1, settings: { x: 1 } },
            { type: 'paragraph', version: 9, settings: { text: 'From the future' } },
            para('After'),
          ],
        },
      },
    );
    const res = await get('/docs/mixed');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<p>Before</p>');
    expect(res.body).toContain('<p>After</p>');
    expect(res.body).not.toContain('From the future');
    expect(res.body).not.toContain('gone.widget');
  });

  it('renders a title, Markdown and links with <script> or javascript: inert', async () => {
    await live(t, {
      kind: 'doc',
      locale: 'en',
      content: {
        path: '/docs/evil',
        title: '<script>alert(1)</script>',
        summary: '"><img src=x onerror=alert(1)>',
        body: [
          para(
            '<script>alert(2)</script> [click](javascript:alert(3)) [ok](https://example.com) [mixed](JaVa\tScRiPt:alert(4))',
          ),
          heading('<img src=x onerror=alert(5)>'),
        ],
      },
    });
    const html = (await get('/docs/evil')).body;
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img src=x/i);
    expect(html).not.toMatch(/href="javascript/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<a href="https://example.com">ok</a>');
    // The footer's `javascript:` link from a menu is dropped to a dead link.
    expect(html).not.toContain('alert(1)"');
  });

  it('builds the same input for a page as a cache would key it, from the live version', async () => {
    const resolved = await resolvePath(t.app, t.app.orm.em.fork(), request('/docs/start'));
    if (resolved.type !== 'page') throw new Error('expected a page');
    const input = await recordInput(ctx(), resolved.live, { locale: 'en', preview: false });
    expect(input).toMatchObject({
      layout: 'docs',
      canonical: '/docs/start',
      status: 200,
      preview: false,
    });
    expect(renderPage(ctx(), input)).toContain('Start here');
  });

  it('draws each block through its renderer, and logs and skips one it cannot draw', async () => {
    const warned: unknown[] = [];
    const log = { warn: (o: unknown) => warned.push(o) } as never;
    const block = (type: string, settings: Record<string, unknown>, version = 1) => ({
      type,
      version,
      settings,
    });
    const out = renderBody(
      t.app,
      log,
      [
        block('widgets.card', { text: '<i>' }),
        block('widgets.boom', {}),
        block('widgets.bare', {}),
        block('widgets.old', {}, 2),
        block('paragraph', { text: 5 }),
        block('image', { uploadId: NO_URL, alt: '' }),
        block('image', { uploadId: '01900000-0000-7000-8000-000000000001', alt: 'Cat' }),
      ],
      { anchors: new Map(), mediaUrl: (id) => (id === NO_URL ? null : `/media/${id}`) },
    );
    expect(out.html).toBe(
      '<div class="card" data-locale="en" title="Search">&lt;i&gt;</div>\n<figure class="pp-figure"><img src="/media/01900000-0000-7000-8000-000000000001" alt="Cat" loading="lazy" decoding="async"></figure>',
    );
    expect(warned.map((w) => (w as { reason: string }).reason)).toEqual([
      'failed',
      'no_renderer',
      'no_renderer',
      'invalid_settings',
    ]);
  });

  it("gives a renderer the reader's language and words, and puts its styles in every head", async () => {
    const block = { type: 'widgets.card', version: 1, settings: { text: 'x' } };
    const es = renderBody(t.app, t.app.log, [block], {
      anchors: new Map(),
      mediaUrl: () => null,
      locale: 'es',
      t: t.app.i18n.forLocale('es'),
    });
    expect(es.html).toBe('<div class="card" data-locale="es" title="Buscar">x</div>');
    for (const path of ['/docs/start', '/blog/hello', '/docs/nowhere']) {
      const head = (await get(path)).body.split('</head>')[0] as string;
      expect(head, path).toContain('.card{color:var(--text-body)}</style>');
    }
  });

  it('fills the frame from its sources: places, share tags, search, banner and cover', async () => {
    const en = (await get('/docs/start')).body;
    expect(en).toContain('<meta name="meter">');
    expect(en).toContain('<meta property="og:title" content="Start here">');
    expect(en).toContain('action="/docs/search"');
    // The search box's own script, deferred, with its data escaped, and its styles.
    expect(en).not.toContain('<script');
    searchScript.on = true;
    const script =
      '<script src="/docs/search.js" defer data-json="/docs/search.json" data-words="&quot;&lt;x&gt;"></script>';
    // Rendered afresh, not from the cache filled above.
    const fresh = await answerPath(request('/docs/start'), ctx());
    const start = 'html' in fresh ? fresh.html : '';
    expect(start).toContain(script);
    expect(start).toContain('.dc-search{display:none}</style>');
    expect((await get('/docs/nowhere')).body).toContain(script);
    expect((await get('/blog/hello')).body).not.toContain('<script');
    // Spanish names another host's script: none is loaded.
    const spanish = await answerPath(request('/es/docs/install'), ctx());
    expect('html' in spanish ? spanish.html : '<script').not.toContain('<script');
    searchScript.on = false;
    // A piece's own page in the frame (docs' search results).
    const input = { ...(await notFoundInput(ctx(), 'en', '/docs/search')), status: 200 as const };
    const framed = renderFramed(ctx(), input, html`<p>${'<b>'}</p>`, 'Search');
    expect(framed).toContain(`<title>Search · ${t.app.name}</title>`);
    expect(framed).toContain('<main id="main" class="pp-main"><p>&lt;b&gt;</p></main>');
    // A piece's own head (its sheet, a feed's link): last in the head, escaped as written.
    const head = html`<link rel="alternate" title="${'a"b'}" href="/feed.xml">`;
    const withHead = renderFramed(ctx(), input, html`<p>x</p>`, 'Search', { head });
    expect(withHead).toContain(
      '<link rel="alternate" title="a&quot;b" href="/feed.xml"></head><body>',
    );
    expect(framed).not.toContain('/feed.xml');
    expect(en).toContain('<a href="/blog/hello">Read more</a>');
    expect(en).toContain('<a class="pp-control" href="#" translate="no">Reference</a>');
    const es = (await get('/es/docs/install')).body;
    expect(es).toContain('<span translate="no">Version 2 is out.</span></p>');
    const ar = (await get('/ar/docs/start')).body;
    expect(ar).not.toContain('class="pp-banner"');
    expect(ar).not.toContain('class="pp-tabs"');
    const id = await live(t, {
      kind: 'post',
      locale: 'en',
      content: { path: '/blog/covered', title: 'Covered', fields: { cover: 'pic' } },
    });
    expect(id).toBeTruthy();
    expect((await get('/blog/covered')).body).toContain(
      '<figure class="pp-cover"><img src="/media/pic" alt=""></figure>',
    );
  });

  it('sends a language to its own translation at its own path', async () => {
    const guide = await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/guide' } });
    await live(t, {
      kind: 'doc',
      locale: 'es',
      sourceItemId: guide,
      content: { path: '/docs/guia', title: 'Guía' },
    });
    const res = await get('/es/docs/guide');
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe('/es/docs/guia');
    expect((await notFoundInput(ctx(), 'en', '/elsewhere')).layout).toBe('site');
  });

  it('previews only a record that has a version, and only for a preview', async () => {
    const actor = { ...owner, preview: {} };
    await expect(
      previewRecord(t.app.ctx({ actor }), '01900000-0000-7000-8000-0000000000ff'),
    ).rejects.toMatchObject({ code: 'not_found' });
    const id = await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/gone' } });
    await unpublishRecord(t.app.ctx({ actor: owner }), id);
    await expect(previewRecord(t.app.ctx({ actor }), id)).rejects.toMatchObject({
      code: 'not_found',
    });
    const page = await live(t, { kind: 'page', locale: 'en', content: { path: '/about/team' } });
    expect((await previewRecord(t.app.ctx({ actor }), page)).html).toContain('class="pp-preview"');
  });
  it('gives 404 publicly for a record taken down, one only scheduled, and a draft in another language', async () => {
    const owned = () => t.app.ctx({ actor: owner });
    const down = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/taken-down' },
    });
    await unpublishRecord(owned(), down);
    expect((await get('/docs/taken-down')).statusCode).toBe(404);
    const later = await createRecord(owned(), {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/later', title: 'Later', fields: {}, body: [] },
    });
    const at = new Date(Date.now() + 3_600_000).toISOString();
    await scheduleRecord(owned(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: at,
    });
    expect((await get('/docs/later')).statusCode).toBe(404);
    // A Spanish draft alone is not public; a Spanish draft of a live English page shows the English.
    await createRecord(owned(), {
      kind: 'doc',
      locale: 'es',
      content: { path: '/docs/borrador', title: 'Borrador', fields: {}, body: [] },
    });
    expect((await get('/es/docs/borrador')).statusCode).toBe(404);
    const source = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/both', title: 'Both' },
    });
    await createRecord(owned(), {
      kind: 'doc',
      locale: 'es',
      sourceItemId: source,
      content: { path: '/docs/both', title: 'Ambos borrador', fields: {}, body: [] },
    });
    const both = (await get('/es/docs/both')).body;
    expect(both).toContain('>Both</h1>');
    expect(both).not.toContain('Ambos borrador');
  });

  it("lists in hreflang only the product's own languages", async () => {
    const source = await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/langs' } });
    await live(t, {
      kind: 'doc',
      locale: 'fr',
      sourceItemId: source,
      content: { path: '/docs/langs' },
    });
    await live(t, {
      kind: 'doc',
      locale: 'es',
      sourceItemId: source,
      content: { path: '/docs/langs' },
    });
    const page = (await get('/docs/langs')).body;
    expect(page).toContain('hreflang="es" href="http://localhost:4301/es/docs/langs"');
    expect(page).not.toContain('hreflang="fr"');
    expect(page).not.toContain('/fr/');
  });
});
