// Search and share (CT21): the sitemap and robots.txt, a person's redirects, the share tags in a
// live page's head, and the default share image.
import { type Ctx, handle } from '@buffcore/server';
import { mediaPages } from '../media/public.ts';
import * as c from './contract.ts';
import { updateRedirects } from './redirects.ts';
import { setShareImage } from './settings.ts';
import { sitemapPages } from './sitemap-page.ts';

export * as seoContract from './contract.ts';
export { SettingEntity, seoEntities } from './entities.ts';
export { jsonLd } from './json-ld.ts';
export { listRedirects, type RedirectRow, updateRedirects } from './redirects.ts';
export { defaultShareImage, SHARE_IMAGE, setShareImage } from './settings.ts';
export { shareImageOf, shareTags } from './share.ts';
export {
  SITEMAP_URLS,
  type SitemapChange,
  type SitemapEntry,
  sitemapEntries,
  sitemapFiles,
} from './sitemap.ts';
export { robotsPage, sitemapPage, sitemapPages } from './sitemap-page.ts';

const says = (name: string, undo: string) => ({
  describe: async (_input: unknown, ctx: Ctx) => ({
    effects: [ctx.t(`publish.effects.${name}`)],
    undo: ctx.t(undo),
  }),
});

/** `update_redirects`, contract 4's: bound with the records' routes (`access/routes.ts`). */
export const redirectsRoute = handle(
  c.updateRedirects,
  async ({ body }, ctx) => ({ redirects: await updateRedirects(ctx, body) }),
  says('update_redirects', 'publish.undo.update_redirects'),
);

/** `set_share_image`, contract 4's: bound with the records' routes too. */
export const shareImageRoute = handle(
  c.setShareImage,
  ({ body }, ctx) => setShareImage(ctx, body),
  says('set_share_image', 'publish.undo.set_share_image'),
);

/** Publish's own public paths: the sitemap, robots.txt and the media live pages show. */
export const seoPages = [...sitemapPages, ...mediaPages];
