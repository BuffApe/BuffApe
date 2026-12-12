// Test-only: a product in English, Spanish and Arabic with publish and site, a source standing in
// for the theme, the stored menus (CT13) and the media library (CT12), whose uploads have a URL
// except `NO_URL`; a kind with its own prefix and a package's own page, for the path check.
import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import publish, {
  createFromTemplate,
  publishRecord,
  recordKind,
  renderSources,
} from '@buffcore/publish';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import site from './server.ts';

export { owner };

const product = defineProduct({
  name: 'Brightfold',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es', 'ar'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
    site: { package: '@buffcore/site', reads: [], hosts: [] },
  },
  root: 'site',
});

/** An upload with no public URL yet, and one with. */
export const NO_URL = '01900000-0000-7000-8000-000000000000';
export const UPLOAD = '01900000-0000-7000-8000-000000000001';

export const THEME_CSS = ':root{--surface-page:#fff}';

const sources = defineModule({
  key: 'sources',
  description: 'Test-only: the theme, media URLs and the menus an owner stored.',
  contributes: [
    renderSources.add({
      sources: {
        themeCss: () => THEME_CSS,
        mediaUrl: (id) => (id === NO_URL ? null : `/media/${id}`),
        menus: async () => ({
          top: { links: [{ label: 'Pricing', href: '/pricing' }] },
          footer: { links: [{ label: 'Status', href: '/status' }] },
        }),
      },
    }),
  ],
});

/** Another piece: a kind under `/help`, and a page of its own at `/status` and under `/tools/`. */
const other = defineModule({
  key: 'other',
  description: 'Test-only: a kind with a prefix and declared pages.',
  contributes: [
    ...recordKind({ kind: 'other.help', layout: 'docs', pathPrefix: '/help', fields: {} }),
  ],
  pages: [
    { path: '/status', handler: async () => ({ status: 200, html: 'ok' }) },
    { path: '/tools/*', handler: async () => ({ status: 200, html: 'ok' }) },
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, sources, other, site],
  });

/** A page's first draft from a template, as the Owner. */
export const fromTemplate = (
  t: TestApp,
  name: string,
  path: string,
  more: { locale?: string; sourceItemId?: string; title?: string } = {},
) =>
  createFromTemplate(t.app.ctx({ actor: owner }), `site.${name}`, {
    locale: more.locale ?? 'en',
    ...(more.sourceItemId ? { sourceItemId: more.sourceItemId } : {}),
    title: more.title ?? `The ${name} page`,
    path,
  });

/** Publish a record's draft as the Owner. */
export const publishDraft = (
  t: TestApp,
  made: { itemId: string; versionId: string; revision: string | null },
) =>
  publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });

/** A page door request for `path`. */
export const request = (path: string) => ({
  method: 'GET' as const,
  path,
  canonical: true,
  query: new URLSearchParams(),
});
