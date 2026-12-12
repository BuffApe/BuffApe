// The post kind (contract 2): a page under /blog in the post layout. Its title and summary are the
// record's own; its fields are a cover (an upload), its topics (names, each with a slug made from
// it) and its author (an operator, whose name identity's public reads give). The paths the
// blog answers itself (its pages of posts, topics, authors and the feed) can't hold a post.
import { zId } from '@buffcore/contracts';
import type { RecordKindDef } from '@buffcore/contracts/content';
import { publishChecks } from '@buffcore/publish';
import { z } from 'zod';

/** The kind's name: the key's own (`blog.`), as an extension's entries are. */
export const POST_KIND = 'blog.post';

/** Where the blog lives: its index is `/blog`, every post under it. */
export const BLOG_PREFIX = '/blog';

/** The most topics a post holds. */
export const MAX_TOPICS = 8;

/**
 * A topic's name: letters (with their combining marks) and digits of any script, words joined by
 * one space or dash ("Release notes", "Q4-2026", "हिन्दी"), at most 40 characters.
 */
export const TopicName = z
  .string()
  .trim()
  .max(40)
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[ -][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u);

/**
 * A topic's address part, made here only (never in SQL): its name composed (NFC), in lowercase
 * the same for every language (`toLowerCase`, not the reader's locale), spaces as dashes.
 */
export const topicSlug = (name: string) =>
  name.normalize('NFC').toLowerCase().normalize('NFC').replaceAll(' ', '-');

export const postKind: RecordKindDef = {
  kind: POST_KIND,
  layout: 'blog',
  pathPrefix: BLOG_PREFIX,
  listed: true,
  feed: true,
  fields: {
    /** The picture at the top (an upload); without one, the page draws one from the theme. */
    cover: zId.optional(),
    /** What the post is about, by name; each topic has a page listing its posts. */
    topics: z
      .array(TopicName)
      .max(MAX_TOPICS)
      .refine((names) => new Set(names.map(topicSlug)).size === names.length)
      .optional(),
    /** Who wrote it: a person's user ID (an operator's). Their name shows in the byline. */
    author: zId.optional(),
  },
};

/** The blog's own pages under the prefix: a post can't take these paths or any under them. */
export const OWN_PARTS = ['page', 'topics', 'authors'] as const;

/** True when `path` is one of the blog's own pages (`/blog/topics/x`), not a post's. */
export function isOwnPath(path: string): boolean {
  const [first] = path.slice(BLOG_PREFIX.length + 1).split('/');
  return (
    path.startsWith(`${BLOG_PREFIX}/`) && (OWN_PARTS as readonly string[]).includes(first as string)
  );
}

/** Refuses publishing a post at the index or at a path the blog's own pages answer. */
export const ownPathCheck = publishChecks.add({
  'blog.own_path': async (_ctx, record) => {
    if (record.kind !== POST_KIND) return null;
    const path = record.content.path.toLowerCase();
    return path === BLOG_PREFIX || isOwnPath(path) ? 'blog.errors.pathTaken' : null;
  },
});
