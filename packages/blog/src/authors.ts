// Authors are the people who work on the product: a post's `author` field holds a person's user ID,
// and the byline shows their name, read through identity's public `findPeople` and
// `activeOperators`, never its tables. Only an active operator (a writer, an editor, the Owner)
// shows as an author, so no customer's name can be put on a public page; a person who left (or is
// gone) shows no byline and has no author page. An author's address is their name's slug and the
// first 6 hex of a SHA-256 of their ID (`lena-okafor-3fa9c2`): stable, and it shows neither the ID
// nor when it was made.
import { createHash } from 'node:crypto';
import { zId } from '@buffcore/contracts';
import { activeOperators, findPeople } from '@buffcore/modules/identity';
import type { Ctx } from '@buffcore/server';

/** The names of these people, by user ID; IDs that aren't an active operator are left out. */
export async function authorNames(
  ctx: Ctx,
  ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => zId.safeParse(id).success))];
  if (!wanted.length) return new Map();
  const staff = new Set((await activeOperators(ctx.em, { userIds: wanted })).map((o) => o.userId));
  const people = await findPeople(
    ctx.em,
    wanted.filter((id) => staff.has(id)),
  );
  return new Map(people.map((p) => [p.id, p.name]));
}

/** The 6 hex that end an author's address. */
export const authorTag = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 6);

/** An author's address part: their name's slug (letters and digits, dashes between) and tag. */
export function authorHandle(id: string, name: string): string {
  const words = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `${words.slice(0, 60).replace(/-+$/, '') || 'author'}-${authorTag(id)}`;
}

/**
 * The active operator an address's tag names, among active operators; null when no one's tag
 * matches. `handle` is their address as it is now: the caller answers only that one.
 */
export async function findAuthor(
  ctx: Ctx,
  asked: string,
): Promise<{ id: string; name: string; handle: string } | null> {
  const tag = /-([0-9a-f]{6})$/.exec(asked)?.[1];
  if (!tag) return null;
  const staff = await activeOperators(ctx.em, {});
  const id = staff.map((o) => o.userId).find((userId) => authorTag(userId) === tag);
  if (!id) return null;
  // An operator is a user: identity keeps the one for the other.
  const person = (await findPeople(ctx.em, [id]))[0] as { name: string };
  return { id, name: person.name, handle: authorHandle(id, person.name) };
}
