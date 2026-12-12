// Test-only: a product in English, Spanish and Arabic with publish and docs, and a source standing
// in for the theme, stored menus (CT13) and the media library (CT12), whose uploads have a URL
// except `NO_URL`.

import { defineProduct } from '@buffcore/config';
import type { SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import publish, { createRecord, publishRecord, renderSources } from '@buffcore/publish';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { DOC_KIND } from './kind/index.ts';
import docs from './server.ts';

export { owner };

const productWith = (features: ('mcp-server' | 'api-keys')[]) =>
  defineProduct({
    name: 'Handbook',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    locales: ['en', 'es', 'ar'],
    features,
    extensions: {
      publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
      docs: { package: '@buffcore/docs', reads: [], hosts: [] },
    },
  });

/** An upload with no public URL yet. */
export const NO_URL = '01900000-0000-7000-8000-000000000000';
export const UPLOAD = '01900000-0000-7000-8000-000000000001';

/** The theme's tokens, cut down. */
export const THEME_CSS = ':root{--surface-page:#fff}';

const site = defineModule({
  key: 'site',
  description: 'Test-only: the theme and media URLs CT12 and the theme will provide.',
  contributes: [
    renderSources.add({
      site: {
        themeCss: () => THEME_CSS,
        mediaUrl: (id) => (id === NO_URL ? null : `/media/${id}`),
      },
    }),
  ],
});

/** The menus navigation (CT13) will store, before docs: a footer, and a `docs` menu docs' replaces. */
const stored = defineModule({
  key: 'stored',
  description: 'Test-only: menus an owner stored.',
  contributes: [
    renderSources.add({
      stored: {
        menus: async () => ({
          footer: { links: [{ label: 'Status', href: '/status' }] },
          docs: { links: [{ label: 'Stored tab', href: '/docs/stored' }] },
        }),
      },
    }),
  ],
});

/** The product with publish and docs; `features` turns on the MCP server for the docs tools. */
export function createApp(features: ('mcp-server' | 'api-keys')[] = []): Promise<TestApp> {
  const product = productWith(features);
  return createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, stored, docs, site],
  });
}

/** Save a doc's first draft as the Owner. */
export const saveDoc = (
  t: TestApp,
  path: string,
  body: SavedBlock[],
  more: { title?: string; summary?: string; locale?: string; sourceItemId?: string } = {},
) =>
  createRecord(t.app.ctx({ actor: owner }), {
    kind: DOC_KIND,
    locale: more.locale ?? 'en',
    ...(more.sourceItemId ? { sourceItemId: more.sourceItemId } : {}),
    content: {
      title: more.title ?? `Title of ${path}`,
      path,
      ...(more.summary ? { summary: more.summary } : {}),
      fields: {},
      body,
    },
  });

/** Save and publish a doc; returns its item ID. */
export async function liveDoc(
  t: TestApp,
  path: string,
  body: SavedBlock[],
  more: Parameters<typeof saveDoc>[3] = {},
): Promise<string> {
  const made = await saveDoc(t, path, body, more);
  await publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });
  return made.itemId;
}

/** A block at version 1. */
export const block = (type: string, settings: Record<string, unknown>): SavedBlock => ({
  type,
  version: 1,
  settings,
});
