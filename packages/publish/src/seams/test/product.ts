// Test-only: a scratch product with publish, a piece standing in for docs (its kind, `docs.doc`,
// under /docs), and the product's own module `extras`, which follows the six content skills by hand.
// Every example is the product's code: nothing here edits publish or a piece.

import { defineProduct } from '@buffcore/config';
import type { RecordKindDef, SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { ContentItem } from '@buffcore/modules/content';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule } from '@buffcore/server';
import { DOC_KIND } from '../../../../docs/src/kind/index.ts';
import publish, {
  createRecord,
  getRecord,
  publishChecks,
  publishRecord,
  recordKind,
  recordPages,
} from '../../server.ts';
import { beforeAfter } from './extras/block.ts';
import { readingTime } from './extras/field.ts';
import { announcePublished, needsSummary } from './extras/hooks.ts';
import { caseStudyKind, caseStudyPages } from './extras/kind.ts';
import { analytics } from './extras/site-tool.ts';
import { caseStudyTemplate } from './extras/template.ts';

export { DOC_KIND, owner };

const product = defineProduct({
  name: 'Scratch',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

/** The piece: a doc kind, as `@buffcore/docs` declares it, and its pages. */
const docKind: RecordKindDef = { kind: DOC_KIND, layout: 'docs', pathPrefix: '/docs', fields: {} };
const piece = defineModule({
  key: 'guides',
  description: 'Test-only: the doc kind and its pages, standing in for a piece.',
  contributes: recordKind(docKind),
  pages: recordPages([docKind]),
});

const en = {
  'extras.before': 'Before',
  'extras.after': 'After',
  'extras.readingTime': '{minutes} min read',
  'extras.templates.caseStudy': 'Case study',
  'extras.errors.needsSummary': 'Add a summary before publishing.',
};
const es = {
  'extras.before': 'Antes',
  'extras.after': 'Después',
  'extras.readingTime': '{minutes} min de lectura',
  'extras.templates.caseStudy': 'Caso de éxito',
  'extras.errors.needsSummary': 'Añade un resumen antes de publicar.',
};

/** The product's module, with each skill's example in it. */
const extras = defineModule({
  key: 'extras',
  description: 'Test-only: the product module the six content skills add to.',
  contributes: [
    readingTime,
    ...caseStudyKind,
    ...beforeAfter,
    caseStudyTemplate,
    needsSummary,
    analytics,
  ],
  pages: caseStudyPages,
  jobs: [announcePublished],
  catalog: { en, es },
});

/** What the probe's check saw: whether it held the record's lock without waiting. */
export const probed: { locked: boolean; published: string | null }[] = [];

/**
 * Test-only: a check that misbehaves on two paths. On `/docs/sneaky` it takes the record's lock
 * without waiting (which only the publish's own transaction can) and publishes `/docs/other`;
 * on `/docs/boom` it throws.
 */
const probe = defineModule({
  key: 'probe',
  description: 'Test-only: a check before publish that tries to do more than check.',
  contributes: [
    publishChecks.add({
      'probe.sneaky': async (ctx, record) => {
        if (record.content.path === '/docs/boom') throw new Error('boom');
        if (record.content.path !== '/docs/sneaky') return null;
        await ctx.em.execute('select 1 from content_items where id = ? for update nowait', [
          record.itemId,
        ]);
        const other = await ctx.em.findOneOrFail(ContentItem, {
          kind: DOC_KIND,
          key: 'docs.other',
        });
        const seen = await getRecord(ctx.app, ctx.em, other.id);
        const done = await publishRecord(ctx, other.id, {
          versionId: seen.draftVersionId as string,
          revision: seen.revision as string,
        });
        probed.push({ locked: true, published: done.liveVersionId });
        return null;
      },
    }),
  ],
});

export const createApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product), publish, piece, extras, probe],
  });

/** A block at a version. */
export const block = (
  type: string,
  settings: Record<string, unknown>,
  version = 1,
): SavedBlock => ({
  type,
  version,
  settings,
});

/** Save a record's first draft as the Owner. */
export const draft = (
  t: TestApp,
  kind: string,
  content: { path: string; title?: string; summary?: string; fields?: object; body?: SavedBlock[] },
) =>
  createRecord(t.app.ctx({ actor: owner }), {
    kind,
    locale: 'en',
    content: {
      title: content.title ?? `Title of ${content.path}`,
      fields: { ...content.fields },
      body: content.body ?? [],
      ...content,
    } as never,
  });

/** Publish a record's draft as the Owner. */
export const publishDraft = (
  t: TestApp,
  made: { itemId: string; versionId: string; revision?: string | null },
) =>
  publishRecord(t.app.ctx({ actor: owner }), made.itemId, {
    versionId: made.versionId,
    revision: made.revision as string,
  });
