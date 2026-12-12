// The newest posts for a section of latest posts (the site's `latest` block): what a reader of a
// language sees, as the index lists them, with the author's name, never their ID.
import type { Ctx } from '@buffcore/server';
import { authorNames } from './authors.ts';
import { listPosts, type PostCard } from './read.ts';

/** A post as a section shows it: `author` is the name, or null when no active operator wrote it. */
export type LatestPost = Omit<PostCard, 'author'> & { author: string | null };

/** The newest posts a reader of `locale` sees, newest first. */
export async function latestPosts(ctx: Ctx, locale: string, limit = 3): Promise<LatestPost[]> {
  const { posts } = await listPosts(ctx, locale, {}, { limit, offset: 0 });
  const names = await authorNames(
    ctx,
    posts.map((p) => p.author),
  );
  return posts.map((p) => ({ ...p, author: (p.author && names.get(p.author)) || null }));
}
