import type { InferEntity } from '@buffcore/db';
import { type Ctx, pageOf } from '@buffcore/server';
import { Notification } from './entities.ts';

type Row = InferEntity<typeof Notification>;

/**
 * A page of rows, newest first: by `createdAt`, then ID (rows of one `notify` share a moment, and
 * UUIDv7s made in the same millisecond aren't in order). The cursor is the last row's ID.
 */
export async function newestFirst(
  ctx: Ctx,
  where: object,
  query: { cursor?: string | undefined; limit: number },
): Promise<{ rows: Row[]; nextCursor: string | null }> {
  const after = query.cursor
    ? await ctx.em.findOne(Notification, { ...where, id: query.cursor })
    : null;
  // A cursor that names none of these rows (one deleted since) ends the list.
  if (query.cursor && !after) return { rows: [], nextCursor: null };
  const before = after && {
    $or: [
      { createdAt: { $lt: after.createdAt } },
      { createdAt: after.createdAt, id: { $lt: after.id } },
    ],
  };
  const found = await ctx.em.find(Notification, before ? { $and: [where, before] } : where, {
    orderBy: { createdAt: 'desc', id: 'desc' },
    limit: query.limit + 1,
  });
  const { items: rows, nextCursor } = pageOf(found, query.limit);
  return { rows, nextCursor };
}
