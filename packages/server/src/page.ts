/** One page of a cursor list: the items, and the cursor of the next page (null on the last). */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Cut a page from rows fetched with `limit + 1`: the first `limit` of them, and the cursor of the
 * last one when a row was left over (there is a next page). The cursor is the row's `id` unless
 * `cursorOf` says otherwise (a list ordered by something else).
 *
 *     const rows = await ctx.em.find(Note, where, { orderBy: { id: 'desc' }, limit: limit + 1 });
 *     return pageOf(rows.map(toNote), limit);
 */
export function pageOf<T extends { id: string }>(rows: readonly T[], limit: number): Page<T>;
export function pageOf<T>(rows: readonly T[], limit: number, cursorOf: (row: T) => string): Page<T>;
export function pageOf<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => string = (row) => (row as { id: string }).id,
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null };
}
