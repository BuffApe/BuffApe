// Test-only: a product with the publish extension (which brings the core blocks), a `doc` record
// kind, a `page` kind limited to paragraphs and headings, and three test blocks: `note` at version
// 3 (upgrades 1 → 2 → 3, each leaving its mark in `trail`), `tally` whose upgrade gives settings
// its schema refuses, and `fragile` whose upgrade throws.

import { defineProduct } from '@buffcore/config';
import type { BlockDefinition } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { recordKind } from '../records/kinds.ts';
import publish from '../server.ts';
import { addBlocks } from './registry.ts';

export const note: BlockDefinition = {
  type: 'note',
  version: 3,
  settings: z
    .object({
      text: z.string().min(1),
      tone: z.enum(['plain', 'warn']),
      trail: z.array(z.number()),
    })
    .strict(),
  upgrades: {
    1: (s) => ({ text: s.body, trail: [1] }),
    2: (s) => ({ ...s, tone: 'plain', trail: [...(s.trail as number[]), 2] }),
  },
};

const tally: BlockDefinition = {
  type: 'tally',
  version: 2,
  settings: z.object({ count: z.number() }),
  upgrades: { 1: () => ({ count: 'many' }) },
};

const fragile: BlockDefinition = {
  type: 'fragile',
  version: 2,
  settings: z.object({}),
  upgrades: {
    1: () => {
      throw new Error('no');
    },
  },
};

const product = defineProduct({
  name: 'Blocks',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const piece = defineModule({
  key: 'guides',
  description: 'Test-only: a record kind and blocks.',
  contributes: [
    ...recordKind({ kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} }),
    ...recordKind({ kind: 'page', layout: 'site', fields: {}, blocks: ['paragraph', 'heading'] }),
    addBlocks(note, tally, fragile),
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({ product, modules: [...buffcoreModules(product), publish, piece] });
