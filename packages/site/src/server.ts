import { recordKind, recordPageHandler } from '@buffcore/publish';
import { defineExtension, FALLBACK_PAGE, ROOT_PAGE } from '@buffcore/server';
import { siteBlocks } from './blocks/index.ts';
import { campaignCheck, campaignGate, campaignJobs } from './campaigns/index.ts';
import { campaignBar } from './frame/index.ts';
import { pageKind } from './kind/index.ts';
import { pathCheck } from './kind/path.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import { siteTemplates } from './templates/index.ts';

export * from './blocks/index.ts';
export * from './campaigns/index.ts';
export { campaignBar } from './frame/index.ts';
export * from './kind/index.ts';
export { pathCheck, sitePathProblem } from './kind/path.ts';
export * from './templates/index.ts';

/**
 * A product's own pages (its guide is the package's README), built on `@buffcore/publish`: the
 * page kind, whose records live at `/` (the home) and any other free path, drawn in the site
 * layout and listed in the sitemap; the site sections (hero, features, steps, quote, FAQ, cards,
 * band, plans); the home, landing, about and pricing templates; a campaign page's top bar
 * without the menu, and its dates, with where its path leads after its end. No tables of its own: pages are content items, as every record is.
 *
 * Its pages are the product's root and the fallback (every path nothing else answers), through
 * publish's resolver: a live page, a redirect, or publish's not-found page in the site's frame. The
 * product's `root: 'site'` setting (written by `ape add @buffcore/site`) lets it claim them, and
 * moves the admin console's home to `/app` (README, "Serving").
 */
export default defineExtension({
  key: 'site',
  description:
    'Pages at / and any free path: the page kind on publish, site sections (hero, features, steps, quote, FAQ, cards, band, plans) and four templates.',
  requires: { buffcore: '>=0.8.0 <0.9.0', modules: ['content', 'publish'] },
  reads: [],
  hosts: [],
  jobs: campaignJobs,
  contributes: [
    ...recordKind(pageKind),
    ...siteBlocks,
    siteTemplates,
    campaignBar,
    pathCheck,
    campaignCheck,
    campaignGate,
  ],
  pages: [
    { path: ROOT_PAGE, handler: recordPageHandler },
    { path: FALLBACK_PAGE, handler: recordPageHandler },
  ],
  catalog: { en, es, ...serverLanguages },
});
