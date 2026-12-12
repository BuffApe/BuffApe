import type { EntityManager } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';

/**
 * Where an upload's ID is held, by the stored text of content's versions, whatever their kind or
 * blocks: what removal and retention go by, so a block this release can't read (a newer version,
 * a type it lacks) or a kind it doesn't register still keeps a file. The typed "used by"
 * (`mediaUses`) is for showing. IDs are matched in lowercase, as the library keeps them.
 */

/** An upload ID as the library keeps and matches it. */
export const mediaId = (id: string) => id.trim().toLowerCase();

/** A content item whose draft or live version holds the ID (title and path when it has them). */
export interface MediaReference {
  itemId: string;
  kind: string;
  locale: string;
  title: string | null;
  path: string | null;
}

/** The content items whose draft or live version holds the upload's ID, the draft's text first. */
export async function currentReferences(
  em: EntityManager,
  uploadId: string,
): Promise<MediaReference[]> {
  const rows = await em.execute<
    { item_id: string; kind: string; locale: string; title: string | null; path: string | null }[]
  >(
    `select distinct on (i.id) i.id as item_id, i.kind, i.locale,
       v.content ->> 'title' as title, v.content ->> 'path' as path
     from ${CONTENT_SQL.items} i
     join ${CONTENT_SQL.versions} v on v.id in (i.draft_version_id, i.live_version_id)
     where strpos(lower(v.content::text), ?) > 0
     order by i.id, v.id = i.live_version_id`,
    [mediaId(uploadId)],
  );
  return rows.map((r) => ({
    itemId: r.item_id,
    kind: r.kind,
    locale: r.locale,
    title: r.title,
    path: r.path,
  }));
}

/** Whether any version at all, earlier ones too, holds the upload's ID. */
export async function referencedAnywhere(em: EntityManager, uploadId: string): Promise<boolean> {
  const [row] = await em.execute<{ held: boolean }[]>(
    `select exists (select 1 from ${CONTENT_SQL.versions} v where strpos(lower(v.content::text), ?) > 0) as held`,
    [mediaId(uploadId)],
  );
  return Boolean(row?.held);
}
