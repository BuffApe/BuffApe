// @vitest-environment node
// Site end to end, in a product with publish and site: each template's sample, made into a page
// with `createFromTemplate` and published, renders through the real resolver and renderer at `/`
// and at its path, as P4 draws it (light and dark, right to left, no script); the landing hides
// the menu; before a home exists `/` is the not-found page; drafts and a newer draft's text never
// reach a public page or the sitemap; a page can't go live where something else answers.
import type { TestApp } from '@buffcore/modules/testing';
import {
  answerPath,
  blockDefinitions,
  createRecord,
  pageTemplates,
  type RenderedPage,
  recordKinds,
  templatesFor,
  updateRecord,
} from '@buffcore/publish';
import type { App } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAGE_KIND } from './kind/index.ts';
import { sitePathProblem } from './kind/path.ts';
import {
  createApp,
  fromTemplate,
  NO_URL,
  owner,
  publishDraft,
  request,
  THEME_CSS,
  UPLOAD,
} from './test-app.ts';

describe('site', () => {
  let t: TestApp;
  const ids: Record<string, string> = {};
  const page = async (path: string, mode?: 'light' | 'dark') =>
    (await answerPath(request(path), t.app.ctx(), mode ? { mode } : {})) as RenderedPage;
  const live = async (
    name: string,
    path: string,
    more: Parameters<typeof fromTemplate>[3] = {},
  ) => {
    const made = await fromTemplate(t, name, path, more);
    await publishDraft(t, made);
    return made;
  };

  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  it('declares the page kind without a prefix, its eight sections and four templates', () => {
    expect(recordKinds.entries(t.app).get(PAGE_KIND)).toMatchObject({
      layout: 'site',
      listed: true,
    });
    expect(recordKinds.entries(t.app).get(PAGE_KIND)?.pathPrefix).toBeUndefined();
    const site = [...blockDefinitions.entries(t.app).keys()].filter((k) => k.startsWith('site.'));
    expect(site.sort()).toEqual(
      ['band', 'cards', 'faq', 'features', 'hero', 'plans', 'quote', 'steps'].map(
        (n) => `site.${n}`,
      ),
    );
    expect(templatesFor(t.app, PAGE_KIND).map(([key]) => key)).toEqual([
      'site.home',
      'site.landing',
      'site.about',
      'site.pricing',
    ]);
    expect(pageTemplates.entries(t.app).get('site.landing')?.fields).toEqual({ menu: 'hidden' });
  });

  it('answers / with the not-found page in the site layout before a home exists', async () => {
    const res = await page('/');
    expect(res.status).toBe(404);
    expect(res.html).toContain('pp-missing');
    expect(res.cacheable).toBe(true);
  });

  it('renders the home template at /, edge to edge, its hero the title, in light and dark', async () => {
    ids.home = (await live('home', '/', { title: 'Welcome' })).itemId;
    for (const mode of ['light', 'dark'] as const) {
      const res = await page('/', mode);
      expect(res.status).toBe(200);
      expect(res.html).toContain(`data-mode="${mode}"`);
      expect(res.html).toContain('<title>Welcome · Brightfold</title>');
      expect(res.html).toContain(THEME_CSS);
      expect(res.html).toContain('.pp-page:has(.st)');
      expect(res.html.match(/<h1 translate="no">/g)).toHaveLength(1);
      expect(res.html).toContain('<h1 translate="no">Your team’s work, in sync</h1>');
      for (const part of ['st-hero st-centered', 'st-features', 'st-steps', 'st-quote st-sunken']) {
        expect(res.html).toContain(`class="st st-${part.replace('st-', '')}`);
      }
      expect(res.html).toContain('<a class="st-button st-primary" href="/sign-up"');
      expect(res.html).toContain('<details open><summary><span translate="no">Is there a free');
      expect(res.html).toContain('<a class="st-card" href="/blog/faster-sync">');
      expect(res.html).toContain('<div class="st-band-box st-brand">');
      // The top menu shows on a page that keeps it.
      expect(res.html).toContain('<ul class="pp-menu"><li><a class="pp-control" href="/pricing"');
      expect(res.html).not.toContain('<span class="st-campaign">');
      expect(res.html).not.toMatch(/<script/);
    }
  });

  it('renders the landing at its path with the menu hidden and its call to action in the bar', async () => {
    await live('landing', '/offer');
    const res = await page('/offer');
    expect(res.status).toBe(200);
    expect(res.html).toContain(
      '<span class="st-campaign"><a class="st-button st-primary" href="/sign-up?offer=winter" translate="no">Claim the offer</a></span>',
    );
    expect(res.html).toContain('.pp-bar:has(.st-campaign)>nav{display:none}');
    expect(res.html).toContain('Offer ends January 31');
  });

  it('renders the about template: "Our story" from plain blocks between sections', async () => {
    await live('about', '/about');
    const res = await page('/about');
    expect(res.html).toContain('<h1 translate="no">We make shared work calm</h1>');
    // The hero alone, then "Our story" (a heading and two paragraphs) before the next section.
    const article = res.html.slice(res.html.indexOf('<article class="pp-page">'));
    const sections = article.split('<section class="pp-section pp-body">').slice(1);
    expect(sections[0]).toMatch(
      /^<section class="st st-hero st-centered">[\s\S]*<\/section><\/section>$/,
    );
    expect(sections[1]).toMatch(
      /^<h2 id="t1">Our story<\/h2><p>We started in a shared studio[^<]*<\/p><p>Today, teams[^<]*<\/p><section class="st st-features">/,
    );
    // The prose's own band: a space-4 gap, a section's spacing from the hero and the next section.
    const prose = '.pp-page:has(.st)>.pp-section:has(.st)';
    expect(res.html).toContain(`${prose}>:not(.st)+:not(.st){margin-block-start:var(--space-4)}`);
    expect(res.html).toContain(
      `${prose}>:is(:first-child,.st+*):not(.st){margin-block-start:var(--space-16)}`,
    );
    expect(res.html).toContain(
      `${prose}>:is(:last-child,:has(+.st)):not(.st){margin-block-end:var(--space-16)}`,
    );
    expect(res.html).toContain(
      '.st-wrap{display:grid;gap:var(--space-8);max-inline-size:72rem;margin-inline:auto;padding:var(--space-16) var(--space-6)}',
    );
    expect(res.html).toContain('st-grid st-cols-2');
    expect(res.html).toContain('<div class="st-band-box st-quiet">');
    expect(res.html).toContain('<a class="st-button st-primary" href="/jobs"');
  });

  it('renders the pricing template: plans in the reader’s language, the popular one marked, the comparison', async () => {
    ids.pricing = (await live('pricing', '/pricing')).itemId;
    const en = await page('/pricing');
    expect(en.html).toContain('<strong>$8</strong><span>per person, a month</span>');
    expect(en.html).toContain('<li class="st-plan st-popular">');
    expect(en.html).toContain('<span class="st-badge">Most popular</span>');
    expect(en.html).toContain('aria-label="Included"');
    expect(en.html).toContain('aria-label="Not included"');
    expect(en.html).toContain('<th scope="col">What you get</th>');
    expect(en.html).not.toMatch(/monthly|yearly/i);
    await live('pricing', '/pricing', { locale: 'es', sourceItemId: ids.pricing as string });
    const es = await page('/es/pricing');
    expect(es.html).toContain('<span class="st-badge">El más elegido</span>');
    expect(es.html).toMatch(/<strong>8\sUS\$<\/strong><span>por persona, al mes<\/span>/);
  });

  it('draws a page right to left in Arabic, and shows the default language’s page in place', async () => {
    await live('home', '/', { locale: 'ar', title: 'مرحبا', sourceItemId: ids.home as string });
    const ar = await page('/ar');
    expect(ar.status).toBe(200);
    expect(ar.html).toContain('<html lang="ar" dir="rtl"');
    expect(ar.html).toContain('st-hero st-centered');
    const shown = await page('/ar/about');
    expect(shown.status).toBe(200);
    expect(shown.html).toContain('<html lang="ar" dir="rtl"');
    expect(shown.html).toContain('class="pp-note"');
    // The hero is the title, but the note that the page isn't translated stays.
    expect(shown.html).toContain('>header:not(:has(.pp-note)){display:none}');
  });

  it('lists live pages in the sitemap, never a draft', async () => {
    await fromTemplate(t, 'about', '/draft-only');
    const res = await t.server.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.body).toContain('/pricing</loc>');
    expect(res.body).toContain('/about</loc>');
    expect(res.body).not.toContain('/draft-only');
  });

  it('never renders a draft, nor a newer draft’s text over the live page', async () => {
    expect((await page('/draft-only')).status).toBe(404);
    const made = await live('about', '/team');
    const draft = await updateRecord(t.app.ctx({ actor: owner }), made.itemId, {
      content: {
        title: 'Secret title',
        body: [
          {
            type: 'site.hero',
            version: 1,
            settings: { title: 'Unannounced launch', text: 'Not public yet' },
          },
        ],
      },
      baseVersionId: null,
      revision: null,
    });
    expect(draft.content.title).toBe('Secret title');
    const res = await page('/team');
    expect(res.status).toBe(200);
    expect(res.html).toContain('We make shared work calm');
    expect(res.html).not.toMatch(/Unannounced launch|Not public yet|Secret title/);
    const map = await t.server.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(map.body).not.toMatch(/Unannounced|Secret/);
  });

  it.each([
    ['/admin/x', 'reserved (the console)'],
    ['/settings', 'a first part the product uses'],
    ['/help/start', 'another kind’s prefix'],
    ['/help', 'another kind’s prefix itself'],
    ['/status', 'a page another package declares'],
    ['/tools/x', 'under a prefix another package declares'],
    ['/tools', 'the root of that prefix'],
    ['/es', 'a language’s prefix'],
    ['/ar', 'another language’s prefix'],
    ['/en', 'the default language’s code'],
    ['/es/pricing', 'a path under a language’s prefix'],
  ])('refuses to publish a page at %s: %s', async (path) => {
    const made = await fromTemplate(t, 'about', path);
    await expect(publishDraft(t, made)).rejects.toMatchObject({
      code: 'publish_refused',
      messageKey: 'site.errors.pathTaken',
    });
  });

  it('lets a page go live at a free path that merely starts like a taken one', async () => {
    const made = await fromTemplate(t, 'about', '/helpful');
    await expect(publishDraft(t, made)).resolves.toBeDefined();
    expect((await page('/helpful')).status).toBe(200);
  });

  it('leaves other kinds to their own prefix, and their pages to their package', async () => {
    const ctx = t.app.ctx({ actor: owner });
    const help = await createRecord(ctx, {
      kind: 'other.help',
      locale: 'en',
      content: { title: 'Start', path: '/help/guide', fields: {}, body: [] },
    });
    await expect(publishDraft(t, help)).resolves.toBeDefined();
    for (const url of ['/status', '/tools/x']) {
      expect((await t.server.inject({ method: 'GET', url })).body).toBe('ok');
    }
  });

  it('draws a hero with a picture from the library beside its words', async () => {
    const made = await createRecord(t.app.ctx({ actor: owner }), {
      kind: PAGE_KIND,
      locale: 'en',
      content: {
        title: 'Pictured',
        path: '/pictured',
        fields: {},
        body: [
          {
            type: 'site.hero',
            version: 1,
            settings: { title: 'Seen', image: UPLOAD, imageAlt: 'Hills at dawn' },
          },
          { type: 'site.hero', version: 1, settings: { title: 'Not yet', image: NO_URL } },
        ],
      },
    });
    await publishDraft(t, made);
    const res = await page('/pictured');
    expect(res.html).toContain('class="st st-hero st-split"');
    expect(res.html).toContain(`<img src="/media/${UPLOAD}" alt="Hills at dawn"`);
    // Only the hero that opens the page is its h1; a later one is a section's h2.
    expect(res.html).toContain('<h1 translate="no">Seen</h1>');
    expect(res.html).toContain('<h2 translate="no">Not yet</h2>');
    // A picture without a public URL yet: the hero draws centered, without it.
    expect(res.html).toContain('class="st st-hero st-centered"');
    expect(res.html).not.toContain(NO_URL);
  });

  it('compares language codes without case', () => {
    const app = { ...t.app, product: { ...t.app.product, locales: ['en', 'pt-BR'] } } as App;
    expect(sitePathProblem(app, '/pt-br')).toBe('locale');
    expect(sitePathProblem(app, '/pt-br/pricing')).toBe('locale');
  });

  describe('served at the root through the page door', () => {
    const send = (method: 'GET' | 'HEAD' | 'POST', url: string) =>
      t.server.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });

    it('answers / with the live home and /about with its page', async () => {
      const home = await send('GET', '/');
      expect(home.statusCode).toBe(200);
      expect(home.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(home.body).toContain('<title>Welcome · Brightfold</title>');
      const about = await send('GET', '/about');
      expect(about.statusCode).toBe(200);
      expect(about.body).toContain('<h1 translate="no">We make shared work calm</h1>');
      expect(about.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
      const head = await send('HEAD', '/about');
      expect([head.statusCode, head.body]).toEqual([200, '']);
    });

    it("answers an unknown path with publish's not-found page in the site's frame, never kept", async () => {
      for (const url of ['/nowhere', '/es/nowhere', '/a/b/c']) {
        const res = await send('GET', url);
        expect(res.statusCode).toBe(404);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toContain('pp-missing');
        expect(res.body).toContain(THEME_CSS);
      }
    });

    it("leaves the API, the console's paths, other packages' pages and other methods alone", async () => {
      for (const url of ['/v1/nope', '/app', '/admin/x', '/people']) {
        const res = await send('GET', url);
        expect(res.statusCode).toBe(404);
        expect(res.json().code).toBe('not_found');
      }
      expect((await send('GET', '/status')).body).toBe('ok');
      const post = await send('POST', '/about');
      expect([post.statusCode, post.json().code]).toEqual([404, 'not_found']);
    });
  });
});
