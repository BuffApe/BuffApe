// The feed (`/blog/rss.xml`, `/es/blog/rss.xml` in each other language): RSS 2.0 of the newest 20
// live posts of that language, every text escaped and every link absolute. Kept in publish's cache
// (`feed:<locale>:<path>`) under the post kind's tag in its language, so a post going live (its
// schedule's job included), taken down, rolled back or deleted clears it at once.
import {
  absolute,
  cachedOutput,
  kindTag,
  localePath,
  type RenderedPage,
  siteLocales,
  splitLocale,
} from '@buffcore/publish';
import type { Ctx, PageAnswer, PageRequest } from '@buffcore/server';
import { authorNames } from './authors.ts';
import { BLOG_PREFIX, POST_KIND } from './kind.ts';
import { listPosts } from './read.ts';

/** How many posts the feed holds. */
export const FEED_SIZE = 20;

const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Text as XML: escaped, and without the control characters XML 1.0 can't hold. */
export const xml = (text: string) =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing what XML refuses is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/[&<>"']/g, (c) => XML_ESCAPES[c] as string);

const element = (name: string, value: string | null | undefined) =>
  value ? `<${name}>${xml(value)}</${name}>` : '';

/** The feed's XML in `locale`. */
export async function feedXml(ctx: Ctx, locale: string): Promise<string> {
  const { app } = ctx;
  const t = app.i18n.forLocale(locale);
  const { posts } = await listPosts(ctx, locale, {}, { limit: FEED_SIZE, offset: 0 });
  const names = await authorNames(
    ctx,
    posts.map((p) => p.author),
  );
  const url = (path: string) => absolute(app, localePath(app, locale, path));
  const items = posts.map((p) => {
    const link = url(p.path);
    const author = p.author ? names.get(p.author) : undefined;
    return `<item>${element('title', p.title)}<link>${xml(link)}</link><guid isPermaLink="true">${xml(link)}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate>${element('description', p.summary)}${element('dc:creator', author)}${p.topics.map((name) => element('category', name)).join('')}</item>`;
  });
  const self = url(`${BLOG_PREFIX}/rss.xml`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>${element('title', t('blog.rss.title', { name: app.name }))}<link>${xml(url(BLOG_PREFIX))}</link>${element('description', t('blog.rss.description', { name: app.name }))}<language>${xml(locale)}</language><atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>${posts[0] ? `<lastBuildDate>${new Date(posts[0].date).toUTCString()}</lastBuildDate>` : ''}${items.join('')}</channel></rss>\n`;
}

/** The page door's handler for the feed in any language. */
export async function feedPage(request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  const { locale } = splitLocale(ctx.app, request.path);
  const render = async (): Promise<RenderedPage> => ({
    status: 200,
    html: await feedXml(ctx, locale),
    type: 'application/rss+xml',
    headers: { 'content-language': locale },
    cacheable: true,
    tags: [],
  });
  return cachedOutput(
    ctx,
    `feed:${locale}:${request.path}`,
    [...new Set([kindTag(locale, POST_KIND), kindTag(siteLocales(ctx.app).fallback, POST_KIND)])],
    render,
    request,
  );
}
