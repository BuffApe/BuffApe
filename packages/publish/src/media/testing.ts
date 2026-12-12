// Test-only: a product with uploads on (kind `content_media`, kept until removed), the publish
// extension, a `doc` kind, a `gallery` block whose upload fields sit in a list, and a
// `quote` block at version 2 with an upgrade from 1.

import { defineProduct } from '@buffcore/config';
import { zId } from '@buffcore/contracts';
import type { BlockDefinition } from '@buffcore/contracts/content';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, type TestApp } from '@buffcore/modules/testing';
import type { UploadKind } from '@buffcore/modules/uploads';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { addBlocks } from '../blocks/registry.ts';
import { recordKind } from '../records/kinds.ts';
import publish from '../server.ts';
import { MEDIA_UPLOAD_KIND } from './library.ts';

export const gallery: BlockDefinition = {
  type: 'gallery',
  version: 1,
  settings: z
    .object({ cover: zId.optional(), items: z.array(z.object({ uploadId: zId })) })
    .strict(),
  uploads: ['cover', 'items.*.uploadId'],
};

export const quote: BlockDefinition = {
  type: 'quote',
  version: 2,
  settings: z.object({ text: z.string(), by: z.string() }).strict(),
  upgrades: { 1: (s) => ({ text: s.words, by: 'unknown' }) },
};

const product = defineProduct({
  name: 'Media',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en'],
  features: ['uploads'],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: a record kind and two blocks.',
  contributes: [
    ...recordKind({ kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} }),
    addBlocks(gallery, quote),
  ],
});

const keep = async (file: { bytes: Uint8Array; type: string }) => file;

/** The product's `content_media` kind, as publish needs it; a test may change it. */
const mediaKind: UploadKind = {
  types: ['image/png'],
  maxMb: 1,
  keepDays: null,
  owner: 'product',
  roles: ['writer', 'editor'],
  process: keep,
};

export const createApp = (media: Partial<UploadKind> = {}): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [
      ...buffcoreModules(product, {
        uploads: {
          kinds: {
            [MEDIA_UPLOAD_KIND]: { ...mediaKind, ...media },
            photo: { types: ['image/png'], maxMb: 1, keepDays: 30, process: keep },
          },
        },
      }),
      publish,
      piece,
    ],
  });

/**
 * An upload row as the uploads module keeps it (no file: the library reads only the row): a
 * content medium belongs to no account; a `photo` to the seeded one. `age` backdates it.
 */
export async function makeUpload(
  t: TestApp,
  options: { kind?: string; expired?: boolean; bytes?: number; age?: string } = {},
): Promise<string> {
  const id = uuidv7();
  const kind = options.kind ?? MEDIA_UPLOAD_KIND;
  const [account] = await t.app.orm.em
    .fork()
    .execute<{ id: string }[]>('select id from accounts limit 1');
  await t.app.orm.em.fork().execute(
    `insert into uploads (id, account_id, profile_id, kind, status, type, created_at, delete_after, bytes)
     values (?, ?, null, ?, 'ready', 'image/png', now() - ?::interval, now() + ?::interval, ?)`,
    [
      id,
      kind === MEDIA_UPLOAD_KIND ? null : account?.id,
      kind,
      options.age ?? '0 days',
      options.expired ? '-1 day' : '30 days',
      options.bytes ?? null,
    ],
  );
  return id;
}
