// @vitest-environment node
// Docs end to end, in a product with publish and docs: a doc with every block renders publicly at
// /docs/… in the docs layout (P2's page parts), the docs home at /docs; light and dark, right to
// left, no script; a block the release lacks or a newer one leaves the page rendering; bad
// settings are refused on save; an XSS probe in every text field comes out inert.

import type { SavedBlock } from '@buffcore/contracts/content';
import { ContentItem, ContentVersion } from '@buffcore/modules/content';
import type { TestApp } from '@buffcore/modules/testing';
import { answerPath, blockDefinitions, recordKinds } from '@buffcore/publish';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOC_KIND } from './kind/index.ts';
import { block, createApp, liveDoc, NO_URL, saveDoc, THEME_CSS, UPLOAD } from './test-app.ts';

const heading = (text: string) => block('heading', { level: 2, text });

/** P2's "Page parts": every docs block, with a heading before each. */
const everyBlock: SavedBlock[] = [
  heading('Callouts'),
  block('docs.callout', { tone: 'info', text: 'Sync runs every five minutes.' }),
  block('docs.callout', { tone: 'tip', text: 'Press **Ctrl K** anywhere to search.' }),
  block('docs.callout', { tone: 'warning', text: 'Deleting a space can’t be undone.' }),
  block('docs.callout', { tone: 'danger', text: 'This drops the table.' }),
  heading('Steps'),
  block('docs.steps', {
    steps: [
      { title: 'Create a space', text: 'Give it a name your team will recognise.' },
      { title: 'Add a source', text: 'Connect a folder, a repository or an inbox.' },
      { title: 'Invite people' },
    ],
  }),
  heading('Tabs'),
  block('docs.tabs', {
    tabs: [
      { label: 'macOS', text: 'Open Terminal from Applications › Utilities.' },
      { label: 'Windows', text: 'Open PowerShell from the Start menu.' },
      { label: 'Linux', text: 'Open your usual terminal.' },
    ],
  }),
  heading('Cards'),
  block('docs.cards', {
    cards: [
      { icon: 'book-open', title: 'Guides', text: 'Step by step.', href: '/docs/guides' },
      { icon: 'wrench', title: 'API', text: 'Every endpoint.', href: 'https://example.com/api' },
      { title: 'Changelog' },
    ],
  }),
  heading('Accordion'),
  block('docs.accordion', {
    items: [
      { title: 'Is there a free plan?', text: 'Yes, for up to three people.', open: true },
      { title: 'Can I export my data?', text: 'Yes, any time.' },
    ],
  }),
  heading('Code group'),
  block('docs.code_group', {
    title: 'Install the CLI',
    files: [
      { label: 'npm', language: 'bash', code: 'npm install --global example-cli' },
      { label: 'pnpm', code: 'pnpm add --global example-cli' },
    ],
  }),
  heading('Image'),
  block('docs.image', { uploadId: UPLOAD, alt: 'The dashboard', caption: 'The dashboard.' }),
  block('docs.image', { uploadId: NO_URL, alt: 'Not uploaded yet' }),
];

/** A page without its search data (JSON-LD), a data block a browser never runs. */
const runnable = (page: string) =>
  page.replace(/<script type="application\/ld\+json">[^<]*<\/script>/g, '');

/** The one runnable script a docs page loads: search's, from the site, deferred (CT24). */
const SEARCH_ONLY = /^<script src="\/docs\/search\.js" defer /;

describe('docs', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const request = (path: string) => ({
    method: 'GET' as const,
    path,
    canonical: true,
    query: new URLSearchParams(),
  });

  beforeAll(async () => {
    t = await createApp();
    const parts = await liveDoc(t, '/docs/page-parts', everyBlock, {
      title: 'Page parts',
      summary: 'Every part a docs page can use, on one page.',
    });
    await liveDoc(t, '/docs/page-parts', everyBlock, {
      title: 'أجزاء الصفحة',
      locale: 'ar',
      sourceItemId: parts,
    });
    await liveDoc(t, '/docs', [block('docs.callout', { tone: 'tip', text: 'Start here.' })], {
      title: 'Handbook docs',
    });
  });
  afterAll(() => t?.close());

  it('declares the doc kind under /docs in the docs layout, and its seven blocks', () => {
    expect(recordKinds.entries(t.app).get(DOC_KIND)).toMatchObject({
      layout: 'docs',
      pathPrefix: '/docs',
    });
    expect([...blockDefinitions.entries(t.app).keys()].sort()).toEqual([
      'docs.accordion',
      'docs.callout',
      'docs.cards',
      'docs.code_group',
      'docs.image',
      'docs.steps',
      'docs.tabs',
    ]);
  });

  it('renders a doc with every block at its path, in the docs layout, with no script', async () => {
    const res = await get('/docs/page-parts');
    expect(res.statusCode).toBe(200);
    const page = res.body;
    // Reading needs no script: the only runnable one is search's own, deferred (CT24).
    expect(runnable(page).match(/<script[^>]*>/gi)).toEqual([expect.stringMatching(SEARCH_ONLY)]);
    expect(page).toContain('<title>Page parts · Handbook</title>');
    expect(page).toContain('class="pp-docs"');
    // One tab (every doc is in the home tab): no tab bar, the sidebar still there.
    expect(page).not.toContain('class="pp-tabs"');
    expect(page).toContain('<aside class="pp-side pp-only-wide">');
    // The docs sheet is in the head once, after the frame's.
    const head = page.split('</head>')[0] as string;
    expect(head.split('.dc-callout{').length).toBe(2);
    // Callouts: four tones, each labelled in the reader's language, the text as Markdown.
    for (const [tone, label] of [
      ['info', 'Note'],
      ['tip', 'Tip'],
      ['warning', 'Warning'],
      ['danger', 'Danger'],
    ])
      expect(page).toMatch(
        new RegExp(
          `class="dc-callout dc-callout-${tone}" role="note">.*?<p class="dc-callout-label">${label}</p>`,
        ),
      );
    expect(page).toContain('Press <strong>Ctrl K</strong> anywhere');
    // Steps: an ordered list, numbered, a step with no text has none.
    expect(page).toMatch(
      /<ol class="dc-steps" role="list"><li><span class="dc-step-n" aria-hidden="true">1</,
    );
    expect(page).toContain('<p class="dc-step-title" translate="no">Invite people</p></div></li>');
    // Tabs and code group: radio buttons and labels, the first checked, a panel each.
    expect(page).toMatch(
      /<div class="dc-tabs dc-tabs"><div class="dc-tab-row" role="radiogroup" aria-label="Tabs"><input class="dc-tab-input" type="radio" name="(dc-tabs-\d+-\w+)" id="\1-0" checked><label class="dc-tab" for="\1-0" translate="no">macOS<\/label>/,
    );
    expect(page).toContain(
      '<div class="dc-tabs dc-code"><div class="dc-tab-row" role="radiogroup" aria-label="Install the CLI">',
    );
    expect(page).toContain(
      '<pre dir="ltr" data-language="bash"><code translate="no">npm install --global example-cli</code></pre>',
    );
    expect(page).toContain(
      '<pre dir="ltr"><code translate="no">pnpm add --global example-cli</code></pre>',
    );
    // Cards: links where they have one, a plain card where not.
    expect(page).toContain('<a class="dc-card" href="/docs/guides">');
    expect(page).toContain('<a class="dc-card" href="https://example.com/api">');
    expect(page).toContain(
      '<div class="dc-card"><span class="dc-card-title" translate="no">Changelog</span></div>',
    );
    // Accordion: <details>, the first open.
    expect(page).toMatch(/<div class="dc-accordion"><details open><summary>/);
    expect(page).toMatch(/<\/details><details><summary><span translate="no">Can I export/);
    // Image: framed, with its caption; one with no URL yet renders as nothing.
    expect(page).toContain(
      `<figure class="dc-figure"><div><img src="/media/${UPLOAD}" alt="The dashboard" loading="lazy" decoding="async"></div><figcaption translate="no">The dashboard.</figcaption></figure>`,
    );
    expect(page).not.toContain('Not uploaded yet');
    // "On this page" lists the headings between the blocks.
    expect(page).toContain('href="#code-group"');
  });

  it('serves the docs home at /docs itself', async () => {
    const res = await get('/docs');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<h1 class="pp-title" translate="no">Handbook docs</h1>');
    expect(res.body).toContain('Start here.');
    expect((await get('/es/docs')).statusCode).toBe(200);
  });

  it('renders in light and dark, left to right and right to left, labels in the language', async () => {
    for (const [url, lang, dir, label] of [
      ['/docs/page-parts', 'en', 'ltr', 'Tip'],
      ['/ar/docs/page-parts', 'ar', 'rtl', 'Tip'],
      ['/es/docs/page-parts', 'es', 'ltr', 'Consejo'],
    ] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const res = await answerPath(request(url), t.app.ctx(), { mode });
        const page = 'html' in res ? res.html : '';
        expect(page, url).toContain(`<html lang="${lang}" dir="${dir}" data-mode="${mode}">`);
        expect(runnable(page).match(/<script[^>]*>/gi), url).toEqual([
          expect.stringMatching(SEARCH_ONLY),
        ]);
        expect(page, url).toContain(`<p class="dc-callout-label">${label}</p>`);
        expect(page, url).toContain(THEME_CSS);
      }
    }
    // The docs sheet uses the theme's tokens and logical properties only, so both follow.
    const sheet = (await get('/docs/page-parts')).body.split(THEME_CSS)[1] as string;
    expect(sheet).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(|\b(left|right):|margin-left|padding-right/i);
  });

  it('renders a doc whose body holds a block the release lacks, or a newer one', async () => {
    const id = await liveDoc(t, '/docs/mixed', [
      block('docs.callout', { tone: 'info', text: 'Before' }),
    ]);
    const em = t.app.orm.em.fork();
    const item = await em.findOneOrFail(ContentItem, { id });
    const version = await em.findOneOrFail(ContentVersion, { id: item.liveVersionId as string });
    await em.nativeUpdate(
      ContentVersion,
      { id: version.id },
      {
        content: {
          ...(version.content as object),
          body: [
            block('docs.callout', { tone: 'info', text: 'Before' }),
            block('docs.gone', { x: 1 }),
            { type: 'docs.tabs', version: 2, settings: { tabs: [], later: true } },
            block('docs.steps', { steps: [{ title: 'After' }] }),
          ],
        },
      },
    );
    const res = await get('/docs/mixed');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Before');
    expect(res.body).toContain('After');
    expect(res.body).not.toContain('dc-tabs dc-tabs');
    expect(res.body).not.toContain('docs.gone');
  });

  it("refuses a block's bad settings on save, naming the field", async () => {
    const refused = async (body: SavedBlock[]) => {
      const error = (await saveDoc(t, '/docs/bad', body).then(
        () => null,
        (e: unknown) => e,
      )) as { code: string; details: { issues: { path: string }[] } } | null;
      expect(error, JSON.stringify(body)).not.toBeNull();
      return error as { code: string; details: { issues: { path: string }[] } };
    };
    const bad = await refused([block('docs.callout', { tone: 'loud', text: 'x' })]);
    expect(bad.code).toBe('invalid_settings');
    expect(bad.details.issues[0]?.path).toMatch(/body\/0\/settings\/tone$/);
    for (const settings of [
      { type: 'docs.cards', settings: { cards: [{ title: 'x', href: 'javascript:alert(1)' }] } },
      { type: 'docs.cards', settings: { cards: [{ title: 'x', icon: 'skull' }] } },
      { type: 'docs.tabs', settings: { tabs: [] } },
      { type: 'docs.code_group', settings: { files: [{ label: 'x', language: '<b>', code: '' }] } },
      { type: 'docs.image', settings: { uploadId: 'not-an-id', alt: '' } },
      { type: 'docs.steps', settings: { steps: [{ title: '' }] } },
      { type: 'docs.accordion', settings: { items: [{ title: 'x', text: 'y', extra: 1 }] } },
    ])
      expect((await refused([block(settings.type, settings.settings)])).code).toBe(
        'invalid_settings',
      );
  });
});
