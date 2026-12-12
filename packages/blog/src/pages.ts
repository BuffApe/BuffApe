// The blog's paths through the page door, signed out like every public page, in the default
// language and under each other's prefix (`/es/blog`): the index (`/blog`, `/blog/page/<n>`), a
// topic's page (`/blog/topics/<slug>[/page/<n>]`), an author's (`/blog/authors/<id>[/page/<n>]`),
// the feed (`/blog/rss.xml`) and every post (`/blog/<path>`). Each is kept in publish's cache once
// rendered; a path the blog can't answer gets publish's own answer (a redirect or not found).
import { answerPath, cachedPage, localePath, siteLocales, splitLocale } from '@buffcore/publish';
import type { App, Ctx, PageAnswer, PageApp, PageDef, PageRequest } from '@buffcore/server';
import { BLOG_PREFIX, topicSlug } from './kind.ts';
import { type List, listPage } from './listing.ts';
import { postAnswer } from './post.ts';
import { feedPage } from './rss.ts';

const INDEX: List = { type: 'index' };

/** A list's path parts after `/blog` and the page asked for; null when they name none. */
export function readList(parts: readonly string[]): { list: List; page: number } | null {
  const [what, name, ...rest] = parts;
  if (what === undefined) return { list: INDEX, page: 1 };
  if (what === 'page') return readPage(parts.slice(1), INDEX);
  if ((what !== 'topics' && what !== 'authors') || !name) return null;
  const list: List =
    what === 'topics' ? { type: 'topic', slug: name } : { type: 'author', handle: name };
  if (!rest.length) return { list, page: 1 };
  return rest[0] === 'page' ? readPage(rest.slice(1), list) : null;
}

/** The last page a list answers: past it, the not-found page, without a query. */
export const MAX_PAGE = 1000;

/** `[<n>]` after `page`: a whole number from 2 (page 1 is the list's own path) to `MAX_PAGE`. */
function readPage(rest: readonly string[], list: List) {
  const [n, ...more] = rest;
  if (more.length || !n || !/^[1-9]\d{0,3}$/.test(n) || n === '1' || Number(n) > MAX_PAGE) {
    return null;
  }
  return { list, page: Number(n) };
}

/** A list's page: rendered and kept, or publish's answer when it has nothing there. */
async function listAnswer(request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  return cachedPage(request, ctx, async () => {
    const { locale, path } = splitLocale(ctx.app, request.path);
    const asked = readList(path.slice(BLOG_PREFIX.length).split('/').filter(Boolean));
    // A slug not written as `topicSlug` writes it (capitals, a decomposed letter) moves there.
    const slug = asked?.list.type === 'topic' ? asked.list.slug : null;
    if (slug !== null && slug !== topicSlug(slug)) {
      const at = request.path.replace(`/topics/${slug}`, `/topics/${topicSlug(slug)}`);
      return { redirect: at, status: 301 };
    }
    const page = asked ? await listPage(ctx, locale, asked.list, asked.page) : null;
    return page ?? answerPath(request, ctx);
  });
}

/** A post's page, kept once rendered. */
const postPage = (request: PageRequest, ctx: Ctx) =>
  cachedPage(request, ctx, () => postAnswer(request, ctx));

/** The blog's paths in every language the product serves. */
export function blogPages(app: PageApp): PageDef[] {
  return siteLocales(app).all.flatMap((locale) => {
    const at = (rest: string) =>
      localePath(app as App, locale, `${BLOG_PREFIX}${rest}`).toLowerCase();
    return [
      { path: at(''), handler: listAnswer },
      { path: at('/page/*'), handler: listAnswer },
      { path: at('/topics/*'), handler: listAnswer },
      { path: at('/authors/*'), handler: listAnswer },
      { path: at('/rss.xml'), handler: feedPage },
      { path: at('/*'), handler: postPage },
    ];
  });
}
