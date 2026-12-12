import { recordKind } from '@buffcore/publish';
import { defineExtension } from '@buffcore/server';
import { ownPathCheck, postKind } from './kind.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import { blogPages } from './pages.ts';
import { postTemplate } from './template.ts';

export { authorHandle, authorNames } from './authors.ts';
export * from './kind.ts';
export { type LatestPost, latestPosts } from './latest.ts';
export { PAGE_SIZE } from './listing.ts';
export { blogPages, MAX_PAGE } from './pages.ts';
export { topicsIn } from './read.ts';
export { FEED_SIZE, feedXml } from './rss.ts';
export { POST_TEMPLATE, postTemplate } from './template.ts';

/**
 * A blog (its guide is the package's README), built on `@buffcore/publish`: the post kind, whose
 * records render at `/blog/…` with their cover, topics and author; the index at `/blog`, newest
 * first and paged; a page for each topic and author; and an RSS feed at `/blog/rss.xml`, in every
 * language the product serves. No tables of its own: posts are content items, as every record is;
 * authors are operators, read through identity's public reads.
 */
export default defineExtension({
  key: 'blog',
  description:
    'A blog under /blog: the post kind on publish, with a cover, topics and an author, the index, topic and author pages, and an RSS feed.',
  requires: { buffcore: '>=0.8.0 <0.9.0', modules: ['content', 'publish'] },
  // An author's name (a person's, marked contact) shows on public pages.
  reads: ['contact'],
  hosts: [],
  contributes: [...recordKind(postKind), ownPathCheck, postTemplate],
  pages: blogPages,
  catalog: { en, es, ...serverLanguages },
});
