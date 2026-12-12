import { recordKind, recordPages } from '@buffcore/publish';
import { defineExtension } from '@buffcore/server';
import { docsBlocks } from './blocks/index.ts';
import { docKind } from './kind/index.ts';
import { docsCopySource, llmsPages, markdownPages } from './llms/index.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import { docsToolRoutes } from './mcp/index.ts';
import { docsNavSource } from './nav/index.ts';
import { docsSearchSource, searchPages, searchPathCheck } from './search/index.ts';

export * from './blocks/index.ts';
export * from './kind/index.ts';
export * from './llms/index.ts';
export * from './mcp/index.ts';
export * from './nav/index.ts';
export * from './search/index.ts';

/**
 * Documentation pages (its guide is the package's README), built on `@buffcore/publish`: the doc
 * kind, whose records render at `/docs/…` (and `/docs` itself, the docs home) in the docs layout,
 * and the blocks a doc uses beside publish's own: callout, steps, tabs, cards, accordion, code
 * group and image; and the `docs` menu (tabs, groups, the sidebar) built from live docs, kept fresh
 * in every language; and Ctrl K search over live docs (`/docs/search`); each live doc as Markdown
 * (`/docs/….md`), `llms.txt`, `llms-full.txt` and the copy-page menu; and read-only docs tools for
 * the product's MCP server. No tables of its own: docs are content items, as every record is.
 */
export default defineExtension({
  key: 'docs',
  description:
    'Documentation pages under /docs: the doc kind on publish, and its blocks (callout, steps, tabs, cards, accordion, code group, image).',
  requires: { buffcore: '>=0.8.0 <0.9.0', modules: ['content', 'publish'] },
  reads: [],
  hosts: [],
  contributes: [
    ...recordKind(docKind),
    ...docsBlocks,
    docsNavSource,
    docsSearchSource,
    searchPathCheck,
    docsCopySource,
  ],
  routes: docsToolRoutes,
  pages: (app) => [
    ...markdownPages(recordPages([docKind])(app), app),
    ...searchPages(app),
    ...llmsPages(app),
  ],
  catalog: { en, es, ...serverLanguages },
});
