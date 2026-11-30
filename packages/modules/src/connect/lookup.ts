import { type DisplayIdTarget, lookUpDisplayId } from '@buffcore/contracts/connect';
import { type Ctx, handle, notFound } from '@buffcore/server';

/**
 * The display-ID lookup (CONNECT.md): the record a display ID names, as its type and ID only. A
 * machine reads display IDs in the inbox list or hears them from a person, and acts by record ID.
 * Every table whose entity has a `displayId` is asked (an account, a profile, an inbox item, a
 * content set, a generation run, a product's own), whichever module owns it, in one query on their
 * unique indexes.
 */

interface DisplayIdTable {
  type: string;
  table: string;
  column: string;
  key: string;
}

/** `InboxItem` → `inbox_item`. */
const snakeCase = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/** The tables that hold display IDs, in the order the modules registered their entities. */
function displayIdTables(ctx: Ctx): DisplayIdTable[] {
  return [...ctx.em.getMetadata().getAll().values()].flatMap((meta) => {
    const column = meta.properties.displayId?.fieldNames[0];
    const [pk, ...more] = meta.primaryKeys;
    const key = pk && more.length === 0 ? meta.properties[pk]?.fieldNames[0] : undefined;
    if (!column || !key) return [];
    return [{ type: snakeCase(meta.className), table: meta.tableName, column, key }];
  });
}

/** The record `displayId` names, as written or in capitals (display IDs are); `not_found` if none. */
export async function lookUp(ctx: Ctx, displayId: string): Promise<DisplayIdTarget> {
  const tables = displayIdTables(ctx);
  const written = [...new Set([displayId, displayId.toUpperCase()])];
  const sql = tables
    .map(
      (t, i) =>
        `select ${i} as n, "${t.key}"::text as id from "${t.table}" where "${t.column}" = any(array[?]::text[])`,
    )
    .join(' union all ');
  const rows = tables.length
    ? await ctx.em.execute<{ n: number; id: string }[]>(
        `${sql} order by n limit 1`,
        tables.map(() => written),
      )
    : [];
  const [found] = rows;
  const table = found && tables[found.n];
  if (!found || !table) throw notFound();
  return { type: table.type, id: found.id };
}

export const lookupRoutes = [
  handle(lookUpDisplayId, ({ params }, ctx) => lookUp(ctx, params.displayId)),
];
