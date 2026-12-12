// Starter drafts: the first time the studio reads a product's content with a piece in (this
// computer's first run of it), each of that piece's templates becomes one draft, once, but only for
// a kind with no records yet: a product that already writes docs gets no starter docs. A row in
// `publish_settings` (`starters.<piece>`) records it, claimed before the drafts are made and in
// the same transaction, so two reads at once make them once and a failure leaves no claim. They
// are ordinary drafts, written through `createFromTemplate`: checked, never published. The console
// says so once (`StarterNotice`), until someone closes the notice.
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { Ctx } from '@buffcore/server';
import { AppError } from '@buffcore/server';
import { recordKindOf } from '../records/kinds.ts';
import { createFromTemplate, type PageTemplate, pageTemplates } from '../seams/templates.ts';
import { localeOf, piecesOf } from './owners.ts';
import type { StarterRecord } from './types.ts';

const PREFIX = 'starters.';

/** A template's name as a path segment: `blog.post` is `post`. */
export const segment = (key: string) =>
  (key.slice(key.indexOf('.') + 1) || key)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'start';

/** Every starter record, made or not yet seen. */
export async function starterRecords(ctx: Ctx): Promise<StarterRecord[]> {
  const rows = await ctx.em.execute<{ value: string }[]>(
    `select value from publish_settings where key like ? order by key`,
    [`${PREFIX}%`],
  );
  return rows.map((row) => JSON.parse(row.value) as StarterRecord);
}

/** The pieces' starters the console hasn't been told about yet. */
export const pendingStarters = async (ctx: Ctx) =>
  (await starterRecords(ctx)).filter((s) => !s.seen && s.made.length > 0);

/** The console's notice was closed: never shown again for that piece. */
export async function dismissStarters(ctx: Ctx, piece: string): Promise<void> {
  const [row] = await ctx.em.execute<{ value: string }[]>(
    'select value from publish_settings where key = ?',
    [`${PREFIX}${piece}`],
  );
  if (!row) return;
  const record = { ...(JSON.parse(row.value) as StarterRecord), seen: true };
  await ctx.em.execute('update publish_settings set value = ? where key = ?', [
    JSON.stringify(record),
    `${PREFIX}${piece}`,
  ]);
}

/** The kinds among these that hold any record, read through `CONTENT_SQL`. */
async function kindsInUse(ctx: Ctx, kinds: readonly string[]): Promise<Set<string>> {
  if (!kinds.length) return new Set();
  const rows = await ctx.em.execute<{ kind: string }[]>(
    `select distinct kind from ${CONTENT_SQL.items} where kind in (?)`,
    [kinds],
  );
  return new Set(rows.map((row) => row.kind));
}

/** One piece's drafts, one per template; a path someone already holds is skipped. */
async function makeFor(
  ctx: Ctx,
  piece: string,
  templates: readonly (readonly [string, PageTemplate])[],
): Promise<StarterRecord> {
  const locale = localeOf(ctx.app);
  const t = ctx.app.i18n.forLocale(locale);
  const record: StarterRecord = { piece, at: new Date().toISOString(), made: [], seen: false };
  const used = await kindsInUse(ctx, [...new Set(templates.map(([, def]) => def.kind))]);
  for (const [key, def] of templates) {
    if (used.has(def.kind)) continue;
    const prefix = recordKindOf(ctx.app, def.kind).pathPrefix ?? '';
    const title = t(def.label);
    const path = `${prefix}/${segment(key)}`;
    try {
      const made = await createFromTemplate(ctx, key, {
        locale,
        title,
        path,
      });
      record.made.push({ itemId: made.itemId, title, path, template: title });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      ctx.log.warn({ template: key, code: error.code }, 'starter draft not made');
    }
  }
  return record;
}

/**
 * Make the starter drafts of every piece with templates that has none recorded yet. Returns the
 * records made by this call; a piece already recorded is never made again, even when its drafts
 * were deleted since.
 */
export async function makeStarters(ctx: Ctx): Promise<StarterRecord[]> {
  const pieceOf = piecesOf(ctx.app, pageTemplates.name);
  const byPiece = new Map<string, (readonly [string, PageTemplate])[]>();
  for (const entry of pageTemplates.entries(ctx.app)) {
    const piece = pieceOf(entry[0]);
    byPiece.set(piece, [...(byPiece.get(piece) ?? []), entry]);
  }
  const made: StarterRecord[] = [];
  for (const [piece, templates] of byPiece) {
    const record = await ctx.em.transactional(async (em) => {
      const claimed = await em.execute<{ id: string }[]>(
        `insert into publish_settings (id, key, value) values (gen_random_uuid(), ?, '{}')
         on conflict (key) do nothing returning id`,
        [`${PREFIX}${piece}`],
      );
      if (!claimed.length) return null;
      const result = await makeFor({ ...ctx, em }, piece, templates);
      await em.execute('update publish_settings set value = ? where key = ?', [
        JSON.stringify(result),
        `${PREFIX}${piece}`,
      ]);
      return result;
    });
    if (record) made.push(record);
  }
  return made;
}
