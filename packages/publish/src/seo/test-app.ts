// Test-only: a product in English and Spanish with uploads on (`content_media`, the product's own),
// publish, and three record kinds: a listed doc under /docs, a listed post under /blog (author,
// cover and its own share image) and an unlisted page under /about. No source stands in for
// publish's own: media URLs and share tags are publish's.

import { defineProduct } from '@buffcore/config';
import type { RecordKindDef, SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  drainJobs,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { MEDIA_UPLOAD_KIND } from '../media/library.ts';
import { recordKind } from '../records/kinds.ts';
import { publishRecord } from '../records/publish.ts';
import { createRecord } from '../records/write.ts';
import { recordPages } from '../render/page.ts';
import publish from '../server.ts';

export { owner };

const product = defineProduct({
  name: 'Atlas',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['uploads'],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const kinds: RecordKindDef[] = [
  { kind: 'doc', layout: 'docs', pathPrefix: '/docs', listed: true, fields: {} },
  {
    kind: 'post',
    layout: 'blog',
    pathPrefix: '/blog',
    listed: true,
    fields: {
      author: z.string().optional(),
      cover: z.string().optional(),
      shareImage: z.string().optional(),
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

const keep = async (file: { bytes: Uint8Array; type: string }) => file;

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [
      ...buffcoreModules(product, {
        uploads: {
          kinds: {
            [MEDIA_UPLOAD_KIND]: {
              types: ['image/png', 'image/svg+xml'],
              maxMb: 1,
              keepDays: null,
              owner: 'product',
              roles: ['writer', 'editor'],
              process: keep,
            },
          },
        },
      }),
      publish,
      piece,
    ],
  });

/** A tiny PNG's first bytes: enough for a type, never decoded. */
export const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);

/** Upload a content medium as the Owner and process it; returns its ID. */
export async function uploadMedium(t: TestApp, bytes = PNG, type = 'image/png'): Promise<string> {
  const res = await t.server.inject({
    method: 'POST',
    url: `/v1/uploads/${MEDIA_UPLOAD_KIND}`,
    headers: { ...actAs(owner), 'content-type': type },
    payload: bytes,
  });
  if (res.statusCode !== 200) throw new Error(`upload failed: ${res.body}`);
  await drainJobs(t.app);
  return res.json().id as string;
}

/** Create a record's draft as the Owner. */
export const draft = (
  t: TestApp,
  kind: string,
  path: string,
  more: {
    body?: SavedBlock[];
    fields?: Record<string, unknown>;
    summary?: string;
    title?: string;
    locale?: string;
    sourceItemId?: string;
  } = {},
) =>
  createRecord(t.app.ctx({ actor: owner }), {
    kind,
    locale: more.locale ?? 'en',
    ...(more.sourceItemId ? { sourceItemId: more.sourceItemId } : {}),
    content: {
      title: more.title ?? `Title of ${path}`,
      path,
      ...(more.summary ? { summary: more.summary } : {}),
      fields: more.fields ?? {},
      body: more.body ?? [],
    },
  });

/** Create and publish a record; returns its item ID. */
export async function live(
  t: TestApp,
  ...args: Parameters<typeof draft> extends [unknown, ...infer R] ? R : never
) {
  const made = await draft(t, ...args);
  await publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });
  return made.itemId;
}

export const image = (uploadId: string): SavedBlock => ({
  type: 'image',
  version: 1,
  settings: { uploadId, alt: 'A chart' },
});

/** A signed-out GET. */
export const visit = (t: TestApp, url: string) => t.server.inject({ method: 'GET', url });
