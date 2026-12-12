// Clearing kept pages after a change commits, never before: a page rendered from the old rows and
// kept before the commit would come back. Every change queues the clear in its own transaction (an
// outbox: it commits or rolls back with the change, and is retried), and a write outside any
// transaction also clears as soon as its own commits, for speed. Clearing twice is harmless.
import { type App, type Ctx, enqueue, type JobDef } from '@buffcore/server';
import { pageStore } from './cache.ts';
import { ALL_PAGES, kindTag, pathTag } from './tags.ts';

/** The job that clears pages by tag once the change that queued it has committed. */
export const CLEAR_PAGES = 'publish.clear_pages';

/** Drop every kept page carrying any of the tags (`tags.ts`). */
export async function clearPages(app: App, tags: readonly string[]): Promise<void> {
  if (tags.length) await pageStore(app).clear(tags);
}

/** Every page: a navigation change, which every page's frame shows. */
export const clearAllPages = (app: App) => clearPages(app, [ALL_PAGES]);

/** Every page of a kind in a language: pages listing that kind's records (menus, listings). */
export const clearKind = (app: App, locale: string, kind: string) =>
  clearPages(app, [kindTag(locale, kind)]);

/** The pages at these paths in a language (a redirect added or removed there). */
export const clearPaths = (app: App, locale: string, paths: readonly string[]) =>
  clearPages(
    app,
    paths.map((path) => pathTag(locale, path)),
  );

/**
 * Run a write in a transaction that may change public pages; it names what it changed with
 * `changed(tags)` (`recordTags(record)` for a record). `CLEAR_PAGES` is queued in the write's
 * transaction, so a crash after the commit leaves pages stale only until the job runs; when the
 * caller held no transaction, the pages are also cleared at once after the commit.
 */
export async function changingPages<T>(
  ctx: Ctx,
  write: (em: Ctx['em'], changed: (tags: readonly string[]) => void) => Promise<T>,
): Promise<T> {
  const tags = new Set<string>();
  const changed = (more: readonly string[]) => {
    for (const tag of more) tags.add(tag);
  };
  const outer = !ctx.em.isInTransaction();
  const result = await ctx.em.transactional(async (em) => {
    const done = await write(em, changed);
    if (tags.size) await enqueue({ ...ctx, em }, CLEAR_PAGES, { tags: [...tags] });
    return done;
  });
  if (outer && tags.size) {
    await clearPages(ctx.app, [...tags]).catch((error: unknown) =>
      ctx.log.warn({ err: error }, 'page cache clear left to its job'),
    );
  }
  return result;
}

export const cacheJobs: JobDef[] = [
  {
    name: CLEAR_PAGES,
    run: (payload, ctx) => clearPages(ctx.app, (payload as { tags: string[] }).tags),
  },
];
