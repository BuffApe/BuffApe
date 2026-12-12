// A blog page in publish's frame (`renderFramed`: menus, places, the language), with the blog's own
// head (`renderFramed`'s `head`): its sheet, the feed's link (P4: "the feed is in the head"), and
// for a post its share tags.
import type { RenderInput } from '@buffcore/contracts/content';
import {
  absolute,
  type Html,
  html,
  kindTag,
  notFoundInput,
  type RenderedPage,
  renderFramed,
  siteLocales,
  trusted,
} from '@buffcore/publish';
import { POST_KIND } from './kind.ts';
import { BLOG_CSS } from './styles.ts';
import { type BlogView, blogPath } from './view.ts';

export const RSS_PATH = '/rss.xml';

/** The feed's link for the head: its title and absolute address in the reader's language. */
export function feedLink(view: BlogView): Html {
  const href = absolute(view.app, blogPath(view, RSS_PATH));
  const title = view.t('blog.rss.title', { name: view.app.name });
  return html`<link rel="alternate" type="application/rss+xml" title="${title}" href="${href}">`;
}

/** The frame's input for a list (the index, a topic's or an author's page): no record, status 200. */
export async function listInput(view: BlogView, path: string): Promise<RenderInput> {
  return { ...(await notFoundInput(view.ctx, view.locale, path)), status: 200 };
}

/** A whole blog page: `main` in the frame, with the blog's head and `share` (a post's tags). */
export function blogDocument(
  view: BlogView,
  input: RenderInput,
  main: Html,
  title: string,
  share: Html | null = null,
): string {
  const head = html`<style>${trusted(BLOG_CSS)}</style>${feedLink(view)}${share ?? ''}`;
  return renderFramed(view.ctx, input, main, title, { head });
}

/** A blog page's answer: kept, under the post kind's tag in the reader's language. */
export function keptPage(view: BlogView, html: string, more: readonly string[] = []): RenderedPage {
  return {
    status: 200,
    html,
    headers: { 'content-language': view.locale },
    cacheable: true,
    // Its lists show the default language's posts in place too (`read.ts`).
    tags: [
      ...new Set([
        kindTag(view.locale, POST_KIND),
        kindTag(siteLocales(view.app).fallback, POST_KIND),
      ]),
      ...more,
    ],
  };
}
