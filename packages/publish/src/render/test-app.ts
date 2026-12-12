// Test-only: a product in English, Spanish and Arabic with three record kinds (a doc under /docs,
// a post under /blog, a page anywhere), their pages at the page door, and a source standing in
// for the menus (CT13), the theme and the media library (CT12).

import { defineProduct } from '@buffcore/config';
import type { RecordKindDef } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, type Ctx, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { addBlocks } from '../blocks/registry.ts';
import { recordKind } from '../records/kinds.ts';
import { publishRecord } from '../records/publish.ts';
import { type CreateRecordInput, createRecord } from '../records/write.ts';
import publish from '../server.ts';
import { blockRenderers } from './blocks.ts';
import { html, trusted } from './html.ts';
import { recordPages } from './page.ts';
import { type Menu, renderSources } from './sources.ts';

export { owner };

export const LOCALES = ['en', 'es', 'ar'] as const;

const product = defineProduct({
  name: 'Pages',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: [...LOCALES],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const kinds: RecordKindDef[] = [
  { kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} },
  {
    kind: 'post',
    layout: 'blog',
    pathPrefix: '/blog',
    fields: {
      author: z.string().optional(),
      topics: z.array(z.string()).optional(),
      cover: z.string().optional(),
    },
  },
  { kind: 'page', layout: 'site', pathPrefix: '/about', fields: {} },
];

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: three record kinds and their public pages.',
  contributes: kinds.flatMap(recordKind),
  pages: recordPages(kinds),
});

/** The theme's tokens, light and dark, as `toCss` writes them (cut down). */
export const THEME_CSS =
  ':root, :root [data-mode="light"] {\n  --surface-page: #fff;\n}\n:root[data-mode="dark"], :root [data-mode="dark"] {\n  --surface-page: #111;\n}\n@media (prefers-color-scheme: dark) {\n  :root:not([data-mode]) {\n    --surface-page: #111;\n  }\n}\n';

/** How many pages were drawn: the frame reads the theme's CSS once per page. */
export const renders = { count: 0 };

/** English has every menu; Spanish a banner with no link and a tab with none; Arabic no menus. */
const menus = async (_ctx: Ctx, locale: string): Promise<Record<string, Menu>> => {
  if (locale === 'ar') return {};
  const p = locale === 'en' ? '' : `/${locale}`;
  const link = locale === 'en' ? { label: 'Read more', href: `${p}/blog/hello` } : undefined;
  return {
    top: {
      links: [{ label: 'Blog', href: `${p}/blog/hello` }],
      banner: { text: 'Version 2 is out.', ...(link ? { link } : {}) },
    },
    docs: {
      links: [
        {
          label: 'Guides',
          href: `${p}/docs/start`,
          children: [
            {
              label: 'Getting started',
              children: [
                { label: 'Start', href: `${p}/docs/start` },
                { label: 'Install', href: `${p}/docs/install` },
                { label: 'Deploy', href: `${p}/docs/deploy` },
              ],
            },
            { label: 'Loose', href: `${p}/docs/loose` },
          ],
        },
        { label: locale === 'en' ? 'Reference' : 'Nowhere' } as never,
      ],
    },
    footer: {
      links: [
        { label: 'Privacy', href: '/privacy' },
        { label: 'Evil', href: 'javascript:alert(1)' },
      ],
    },
  } as Record<string, Menu>;
};

// Keyed `sources`, not `site`: that is the site extension's key, and `ape check boundaries` finds
// a module's folder by the first file that declares its key.
const site = defineModule({
  key: 'sources',
  description: 'Test-only: what CT7, CT12, CT13, CT21 and CT24 will provide.',
  contributes: [
    renderSources.add({
      sources: {
        menus,
        themeCss: () => {
          renders.count += 1;
          return THEME_CSS;
        },
        mediaUrl: (id) => (id === NO_URL ? null : `/media/${id}`),
        places: async (_ctx, locale) =>
          locale === 'en'
            ? {
                head: [{ part: 'meter', settings: {}, consent: 'analytics' }],
                footer: [{ part: 'missing', settings: {}, consent: null }],
              }
            : {},
        part: (placed) => (placed.part === 'meter' ? trusted('<meta name="meter">') : null),
        shareTags: async (_ctx, page) =>
          html`<meta property="og:title" content="${page.record?.title}">`,
        searchPath: (locale) => (locale === 'en' ? '/docs/search' : null),
        // While a test turns it on, English loads a script (one bad `data-*` name left out) and
        // Spanish names another host's.
        searchAssets: (_app, locale) => {
          if (!searchScript.on) return null;
          if (locale === 'en') {
            const data = { json: '/docs/search.json', 'Bad name': 'x', words: '"<x>' };
            return { script: '/docs/search.js', data, css: '.dc-search{display:none}' };
          }
          return locale === 'es' ? { script: '//elsewhere.test/x.js', data: {}, css: '' } : null;
        },
      },
    }),
  ],
});

/** Whether the source gives the search box a script: off, so pages carry none. */
export const searchScript = { on: false };

/** An upload with no public URL yet. */
export const NO_URL = '01900000-0000-7000-8000-000000000000';

/** Blocks a piece adds: one drawn by its renderer, one that throws, one with none, one behind. */
const widgets = defineModule({
  key: 'widgets',
  description: 'Test-only: blocks and their renderers.',
  contributes: [
    addBlocks(
      { type: 'widgets.card', version: 1, settings: z.object({ text: z.string() }) },
      { type: 'widgets.boom', version: 1, settings: z.object({}) },
      { type: 'widgets.bare', version: 1, settings: z.object({}) },
      {
        type: 'widgets.old',
        version: 2,
        settings: z.object({}),
        upgrades: { 1: (settings) => settings },
      },
    ),
    blockRenderers.add({
      'widgets.card': {
        type: 'widgets.card',
        version: 1,
        render: (settings: { text: string }, { locale, t }) =>
          html`<div class="card" data-locale="${locale}" title="${t('publish.page.search')}">${settings.text}</div>`,
        css: '.card{color:var(--text-body)}',
      },
      'widgets.boom': {
        type: 'widgets.boom',
        version: 1,
        render: () => {
          throw new Error('boom');
        },
      },
      'widgets.old': { type: 'widgets.old', version: 1, render: () => trusted('<p>old</p>') },
    }),
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, piece, site, widgets],
  });

/** Create and publish a record; returns its item ID. */
export async function live(
  t: TestApp,
  input: Omit<CreateRecordInput, 'content'> & {
    content: Partial<CreateRecordInput['content']> & { path: string };
  },
): Promise<string> {
  const ctx = t.app.ctx({ actor: owner });
  const made = await createRecord(ctx, {
    ...input,
    content: { title: `Title of ${input.content.path}`, fields: {}, body: [], ...input.content },
  });
  await publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });
  return made.itemId;
}
