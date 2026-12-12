// Test-only: a small product with the publish extension, a piece that declares two record kinds
// (`doc` under /docs, `page` anywhere) and a product module that adds a field to `doc`.

import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import publish from '../server.ts';
import { recordFields, recordKind } from './kinds.ts';
import type { CreateRecordInput } from './write.ts';

export { owner };

const product = defineProduct({
  name: 'Pages',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: two record kinds.',
  contributes: [
    ...recordKind({
      kind: 'doc',
      layout: 'docs',
      pathPrefix: '/docs',
      fields: { order: z.number().int().optional() },
    }),
    ...recordKind({ kind: 'page', layout: 'site', fields: {} }),
  ],
});

const shop = defineModule({
  key: 'shop',
  description: 'Test-only: the product, adding a field to a kind it does not own.',
  contributes: [
    recordFields.add({
      reading_time: { kind: 'doc', fields: { reading_time: z.number().int().min(1).optional() } },
    }),
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, piece, shop],
  });

/** A record's body: a doc at `path` in English unless told otherwise. */
export const doc = (
  path: string,
  more: Partial<CreateRecordInput['content']> = {},
  kind = 'doc',
  locale = 'en',
): CreateRecordInput => ({
  kind,
  locale,
  content: { title: `Title of ${path}`, path, fields: {}, body: [], ...more },
});
