// How many records use each block and each kind, on the database the studio reads (this
// computer's development data). Content's rows are read through `CONTENT_SQL`, never its tables.
// A record counts as live when its published version uses the block, and as a draft when its
// draft does: a live record whose newer draft drops a block still counts live, not as a draft.
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { Ctx } from '@buffcore/server';
import type { Usage } from './types.ts';

/** A body as a list of blocks, or an empty list for anything else. */
const BLOCKS = `cross join lateral jsonb_array_elements(case when jsonb_typeof(v.content->'body') = 'array' then v.content->'body' else '[]'::jsonb end) b`;

/** Live records and drafts using each block type, among records of the given kinds. */
export async function blockUsage(ctx: Ctx, kinds: readonly string[]): Promise<Map<string, Usage>> {
  if (!kinds.length) return new Map();
  const rows = await ctx.em.execute<{ type: string; live: number; drafts: number }[]>(
    `select b->>'type' as type,
       count(distinct case when v.id = i.live_version_id then i.id end)::int as live,
       count(distinct case when v.id = i.draft_version_id then i.id end)::int as drafts
     from ${CONTENT_SQL.items} i
     join ${CONTENT_SQL.versions} v on v.id = i.live_version_id or v.id = i.draft_version_id
     ${BLOCKS}
     where i.kind in (?) and jsonb_typeof(b) = 'object'
     group by 1`,
    [kinds],
  );
  return new Map(rows.map((r) => [r.type, { live: r.live, drafts: r.drafts }]));
}

/** Live records and drafts of each kind. */
export async function kindUsage(ctx: Ctx, kinds: readonly string[]): Promise<Map<string, Usage>> {
  if (!kinds.length) return new Map();
  const rows = await ctx.em.execute<{ kind: string; live: number; drafts: number }[]>(
    `select i.kind,
       count(*) filter (where i.live_version_id is not null)::int as live,
       count(*) filter (where i.draft_version_id is not null)::int as drafts
     from ${CONTENT_SQL.items} i where i.kind in (?) group by 1`,
    [kinds],
  );
  return new Map(rows.map((r) => [r.kind, { live: r.live, drafts: r.drafts }]));
}

/** For each block type stored at a version below `current`: the oldest, and how many versions hold it. */
export async function olderBlocks(
  ctx: Ctx,
  kinds: readonly string[],
  current: ReadonlyMap<string, number>,
): Promise<Map<string, { from: number; total: number }>> {
  const older = new Map<string, { from: number; total: number }>();
  if (!kinds.length) return older;
  const rows = await ctx.em.execute<{ type: string; version: string; id: string }[]>(
    `select distinct b->>'type' as type, b->>'version' as version, v.id
     from ${CONTENT_SQL.items} i
     join ${CONTENT_SQL.versions} v on v.item_id = i.id
     ${BLOCKS}
     where i.kind in (?) and v.state in ('published', 'draft') and jsonb_typeof(b) = 'object'`,
    [kinds],
  );
  const seen = new Map<string, Set<string>>();
  for (const { type, version, id } of rows) {
    const at = Number(version);
    const now = current.get(type);
    if (now === undefined || !Number.isInteger(at) || at >= now) continue;
    const ids = seen.get(type) ?? new Set<string>();
    ids.add(id);
    seen.set(type, ids);
    older.set(type, { from: Math.min(older.get(type)?.from ?? at, at), total: ids.size });
  }
  return older;
}
