// Test-only: the product the deploy check runs on. Its blocks are the "new release": `note` at
// version 3 (upgrades 1 → 2 → 3), and `doc` and `page` kinds (`page` allows only paragraphs and
// headings). An older release's bodies are written straight into content's versions, as a
// release before this one saved them.

import { defineProduct } from '@buffcore/config';
import type { BlockDefinition, SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { addBlocks } from '../blocks/registry.ts';
import { createRecord, publishRecord } from '../records/index.ts';
import { recordKind } from '../records/kinds.ts';
import publish from '../server.ts';

export const note: BlockDefinition = {
  type: 'note',
  version: 3,
  settings: z.object({ text: z.string().min(1), tone: z.enum(['plain', 'warn']) }).strict(),
  upgrades: {
    1: (s) => ({ text: s.body }),
    2: (s) => ({ ...s, tone: 'plain' }),
  },
};

const product = defineProduct({
  name: 'Releases',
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
  description: 'Test-only: record kinds and a versioned block.',
  contributes: [
    ...recordKind({ kind: 'doc', layout: 'docs', pathPrefix: '/docs', fields: {} }),
    ...recordKind({ kind: 'page', layout: 'site', fields: {}, blocks: ['paragraph', 'heading'] }),
    addBlocks(note),
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, piece],
  });

export const para = (text: string): SavedBlock => ({
  type: 'paragraph',
  version: 1,
  settings: { text },
});
export const oldNote = (body: string): SavedBlock => ({
  type: 'note',
  version: 1,
  settings: { body },
});
export const currentNote = (text: string): SavedBlock => ({
  type: 'note',
  version: 3,
  settings: { text, tone: 'plain' },
});

/** A record saved by this release, then its version's body set as an older release saved it. */
export async function seed(
  t: TestApp,
  path: string,
  body: SavedBlock[] | unknown,
  options: { publish?: boolean; kind?: string } = {},
): Promise<{ itemId: string; versionId: string; revision: string | null }> {
  const ctx = t.app.ctx({ actor: owner });
  const made = await createRecord(ctx, {
    kind: options.kind ?? 'doc',
    locale: 'en',
    content: { title: 'T', path, fields: {}, body: [para('x')] },
  });
  const versionId = made.versionId;
  const revision = made.revision;
  if (options.publish)
    await publishRecord(ctx, made.itemId, { versionId, revision: revision as string });
  await setBody(t, versionId, body);
  return { itemId: made.itemId, versionId, revision };
}

/** Write a version's body as it is, past every check. */
export const setBody = (t: TestApp, versionId: string, body: unknown) =>
  t.app.orm.em
    .fork()
    .execute(
      `update content_versions set content = jsonb_set(content, '{body}', ?::jsonb) where id = ?`,
      [JSON.stringify(body), versionId],
    );

/** A version's stored body. */
export async function bodyOf(t: TestApp, versionId: string): Promise<unknown> {
  const [row] = await t.app.orm.em
    .fork()
    .execute<{ body: unknown }[]>(
      `select content->'body' as body from content_versions where id = ?`,
      [versionId],
    );
  return row?.body;
}
