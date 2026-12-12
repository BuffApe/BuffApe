// Test-only: a product with publish, a piece standing in for the blog (`@buffcore/blog` is built in
// parallel): the `post` kind under /blog, a `blog.quote` block at version 2 with an upgrade from 1
// and its renderer, a `blog.related` block with no known sample, and a `blog.post` template; and
// the product's own field on posts; and a piece standing in for docs with one `docs.callout` block
// at version 2, whose upgrade keeps a text that version 2 limits to 20 characters.
import { defineProduct } from '@buffcore/config';
import type { SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { z } from 'zod';
import { addBlocks } from '../blocks/registry.ts';
import { createRecord, publishRecord, updateRecord } from '../records/index.ts';
import { recordFields, recordKind } from '../records/kinds.ts';
import { blockRenderers } from '../render/blocks.ts';
import { html } from '../render/html.ts';
import { pageTemplates } from '../seams/templates.ts';
import publish from '../server.ts';

const product = defineProduct({
  name: 'Studio',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const blog = defineModule({
  key: 'blog',
  description: 'Test-only: a blog piece with a post kind, two blocks and a template.',
  contributes: [
    ...recordKind({
      kind: 'post',
      layout: 'blog',
      pathPrefix: '/blog',
      feed: true,
      fields: { cover: z.string().optional(), topics: z.array(z.string()).default([]) },
    }),
    addBlocks(
      {
        type: 'blog.quote',
        version: 2,
        labelKey: 'blog.blocks.quote',
        settings: z.object({ text: z.string().min(1).max(20) }).strict(),
        upgrades: { 1: (s) => ({ text: s.body }) },
      },
      {
        type: 'blog.related',
        version: 1,
        settings: z.object({ heading: z.string(), count: z.number().int().min(1) }).strict(),
      },
    ),
    blockRenderers.add({
      'blog.quote': {
        type: 'blog.quote',
        version: 2,
        render: (s: { text: string }) => html`<blockquote class="bq">${s.text}</blockquote>`,
        css: '.bq{margin:0}',
      },
    }),
    pageTemplates.add({
      'blog.post': {
        kind: 'post',
        label: 'blog.templates.post',
        body: [
          { type: 'heading', version: 1, settings: { level: 2, text: 'How we plan a week' } },
          { type: 'blog.quote', version: 1, settings: { body: 'Ship it' } },
        ],
      },
    }),
  ],
  catalog: { en: { 'blog.templates.post': 'Post', 'blog.blocks.quote': 'Pull quote' } },
});

const docs = defineModule({
  key: 'docs',
  description: 'Test-only: a docs piece with one block.',
  contributes: [
    addBlocks({
      type: 'docs.callout',
      version: 2,
      settings: z.object({ text: z.string().max(20) }).strict(),
      upgrades: { 1: (s) => ({ text: s.body }) },
    }),
  ],
});

const app = defineModule({
  key: 'notes',
  description: 'Test-only: the product’s own field on posts.',
  contributes: [
    recordFields.add({ series: { kind: 'post', fields: { series: z.string().optional() } } }),
  ],
});

export const createStudioApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, docs, blog, app],
  });

export const quote = (text: string, version = 2): SavedBlock =>
  version === 2
    ? { type: 'blog.quote', version, settings: { text } }
    : { type: 'blog.quote', version, settings: { body: text } };
/** A callout as version 1 saved it (`body`), or as version 2 does (`text`). */
export const callout = (text: string, version = 2): SavedBlock =>
  version === 2
    ? { type: 'docs.callout', version, settings: { text } }
    : { type: 'docs.callout', version, settings: { body: text } };
export const para = (text: string): SavedBlock => ({
  type: 'paragraph',
  version: 1,
  settings: { text },
});

/** A post: created, published when asked, then a newer draft with `draft` as its body. */
export async function post(
  t: TestApp,
  path: string,
  body: SavedBlock[],
  options: { publish?: boolean; draft?: SavedBlock[] } = {},
) {
  const ctx = t.app.ctx({ actor: owner });
  const made = await createRecord(ctx, {
    kind: 'post',
    locale: 'en',
    content: { title: 'T', path, fields: {}, body },
  });
  if (options.publish)
    await publishRecord(ctx, made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
  if (options.draft)
    await updateRecord(ctx, made.itemId, {
      content: { body: options.draft },
      baseVersionId: null,
      revision: null,
    });
  return made;
}

/** Write a version's body as an older release saved it, past every check. */
export const setBody = (t: TestApp, versionId: string, body: unknown) =>
  t.app.orm.em
    .fork()
    .execute(
      `update content_versions set content = jsonb_set(content, '{body}', ?::jsonb) where id = ?`,
      [JSON.stringify(body), versionId],
    );
