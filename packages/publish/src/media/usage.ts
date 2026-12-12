import type { BlockDefinitions, RecordContent, SavedBlock } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { App } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { blocksOf } from '../blocks/registry.ts';
import { recordKinds } from '../records/kinds.ts';

/**
 * Where uploads are used, computed from records' bodies on demand: every draft and live version
 * of every record kind, read at this release's block versions, and in each block the settings its
 * definition names in `uploads` (the core `image` block's `uploadId`). Earlier versions don't
 * count: they are history, not pages. This is what the library shows; removal and retention go by
 * the stored text instead (`references.ts`), which no unreadable block can hide.
 */

/** A record using an upload, and in which of its versions. */
export interface MediaUse {
  itemId: string;
  kind: string;
  locale: string;
  /** The draft's title and path when it has one, else the live version's. */
  title: string;
  path: string;
  versions: ('draft' | 'live')[];
}

/** The values at a path of keys in settings, `*` stepping into every item of a list. */
export function valuesAt(value: unknown, path: readonly string[]): unknown[] {
  if (!path.length) return [value];
  const [step, ...rest] = path as [string, ...string[]];
  if (step === '*') return Array.isArray(value) ? value.flatMap((v) => valuesAt(v, rest)) : [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return valuesAt((value as Record<string, unknown>)[step], rest);
}

/** The upload IDs a body's blocks hold, at this release's versions. */
export function uploadIdsIn(blocks: BlockDefinitions, body: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(body)) return ids;
  for (const block of body as SavedBlock[]) {
    const def = blocks.get(block.type);
    // A block this release couldn't upgrade isn't read: its settings aren't the definition's.
    if (!def?.uploads || def.version !== block.version) continue;
    for (const path of def.uploads) {
      for (const v of valuesAt(block.settings, path.split('.')))
        if (typeof v === 'string') ids.add(v.toLowerCase());
    }
  }
  return ids;
}

/**
 * Who uses each upload: the records whose draft or live version holds it, by upload ID. With
 * `uploadId`, only that upload's (the database skips bodies that don't mention it).
 */
export async function mediaUses(
  app: App,
  em: EntityManager,
  uploadId?: string,
): Promise<Map<string, MediaUse[]>> {
  const blocks = blocksOf(app);
  const types = [...blocks.values()].filter((d) => d.uploads?.length).map((d) => d.type);
  const kinds = [...recordKinds.entries(app).keys()];
  const uses = new Map<string, Map<string, MediaUse>>();
  const rows = await em.execute<
    { item_id: string; kind: string; locale: string; live: boolean; content: RecordContent }[]
  >(
    `select i.id as item_id, i.kind, i.locale, v.id = i.live_version_id as live, v.content
     from ${CONTENT_SQL.items} i
     join ${CONTENT_SQL.versions} v on v.id in (i.draft_version_id, i.live_version_id)
     where i.kind in (select jsonb_array_elements_text(?::jsonb))
       and jsonb_typeof(v.content -> 'body') = 'array'
       and exists (select 1 from jsonb_array_elements(v.content -> 'body') b
         where b ->> 'type' in (select jsonb_array_elements_text(?::jsonb)))
       ${uploadId ? 'and strpos(lower(v.content::text), ?) > 0' : ''}
     order by i.id, live`,
    [JSON.stringify(kinds), JSON.stringify(types), ...(uploadId ? [uploadId.toLowerCase()] : [])],
  );
  for (const row of rows) {
    for (const id of uploadIdsIn(blocks, currentBody(app, row.content.body))) {
      if (uploadId && id !== uploadId.toLowerCase()) continue;
      const byItem = uses.get(id) ?? new Map<string, MediaUse>();
      uses.set(id, byItem);
      const use = byItem.get(row.item_id) ?? {
        itemId: row.item_id,
        kind: row.kind,
        locale: row.locale,
        // Drafts come first in each record's rows, so their title and path win.
        title: row.content.title,
        path: row.content.path,
        versions: [],
      };
      use.versions.push(row.live ? 'live' : 'draft');
      byItem.set(row.item_id, use);
    }
  }
  return new Map([...uses].map(([id, byItem]) => [id, [...byItem.values()]]));
}
