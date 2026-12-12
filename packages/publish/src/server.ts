import { defineExtension } from '@buffcore/server';
import { access, routes } from './access/index.ts';
import { previewRoutes } from './admin/editor/preview.ts';
import { cacheJobs } from './cache/index.ts';
import { releaseCheck } from './check/index.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import { mediaEntities, mediaJobs, mediaPrivacy } from './media/index.ts';
import migrations from './migrations/index.ts';
import { navEntities, navJobs, navRoutes, navSource } from './nav/index.ts';
import { entities, jobs, recordsPrivacy } from './records/index.ts';
import { seoEntities, seoPages } from './seo/index.ts';
import { starterRoutes, studioEntry } from './studio/index.ts';

export * from './access/index.ts';
export * from './blocks/index.ts';
export * from './cache/index.ts';
export * from './check/index.ts';
export * from './history/index.ts';
export * from './media/index.ts';
export { MEDIA_PATH, previewMediaPath, publicMediaPath } from './media/public.ts';
export * from './nav/index.ts';
export * from './records/index.ts';
export * from './render/index.ts';
export * from './seams/index.ts';
export * from './seo/index.ts';
export * from './studio/index.ts';
export * from './transfer/index.ts';

/**
 * The shared base of published content (its guide is the package's README): record kinds on the
 * content module, each record with a public path, fields and a body, its status worked out from
 * content's versions, and publishing at a set time. A piece (docs, a blog, pages) declares its
 * kinds with `recordKind(def)`; a product adds fields to them with `recordFields`. Publish brings
 * the core blocks (paragraph, heading, image) to every product; a piece adds its own with
 * `addBlocks`, each type starting with its key (`docs.callout`), as an extension's entries do.
 */
export default defineExtension({
  key: 'publish',
  description:
    'The shared base of published content: record kinds on content, with public paths, fields, a body of blocks, status and scheduled publishing.',
  requires: { buffcore: '>=0.8.0 <0.9.0', modules: ['content'] },
  reads: [],
  hosts: [],
  // Content media: the product's own uploads, deleted by publish once nothing keeps them.
  uploads: ['content_media'],
  entities: [...entities, ...mediaEntities, ...seoEntities, ...navEntities],
  migrations,
  jobs: [...jobs, ...mediaJobs, ...cacheJobs, ...navJobs],
  routes: [...routes, ...previewRoutes, ...navRoutes, ...starterRoutes],
  // The sitemap, robots.txt and the media live pages show; record kinds' pages are their pieces'.
  pages: seoPages,
  contributes: [
    ...recordsPrivacy,
    releaseCheck,
    ...access,
    ...mediaPrivacy,
    navSource,
    studioEntry,
  ],
  catalog: { en, es, ...serverLanguages },
});
