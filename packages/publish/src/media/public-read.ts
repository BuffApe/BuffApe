// The two reads behind a public medium (`public.ts`): is it a ready content medium (one indexed
// read), and does a live page shown now or the default share image use it (a search, asked once
// and kept).
import { CONTENT_SQL } from '@buffcore/modules/content';
import { UPLOADS_SQL } from '@buffcore/modules/uploads';
import type { Ctx } from '@buffcore/server';
import { recordKinds } from '../records/kinds.ts';
import { nextChange, shownAt } from '../seams/gates.ts';
import { SHARE_IMAGE } from '../seo/settings.ts';
import { MEDIA_UPLOAD_KIND } from './library.ts';

/** Whether the ID is a ready content medium: one indexed read, before any text search. */
export async function isMedium(ctx: Ctx, id: string): Promise<boolean> {
  const [row] = await ctx.em.execute<{ id: string }[]>(
    `select id from ${UPLOADS_SQL} u where id = ? and kind = ? and status = 'ready'`,
    [id, MEDIA_UPLOAD_KIND],
  );
  return Boolean(row);
}

/** Whether a medium is public, and when that may next change on its own (a window's edge). */
export interface PublicFact {
  yes: boolean;
  until: Date | null;
}

/** How many live versions holding a medium are read at a time, until one is shown. */
export const HOLDERS_BATCH = 50;

/**
 * Whether the upload is the default share image, or a live version of a record that is shown now
 * (`pageGates`: not a campaign page before its start or after its end) holds its ID: a search of
 * live versions' text, so `mediaPage` asks only for a real medium, and keeps the answer. It stops
 * at the first holder shown now, kept until that one's end; a "no" read every holder and is kept
 * until the soonest start among them.
 */
export async function isPublicMedia(
  ctx: Ctx,
  uploadId: string,
  batch = HOLDERS_BATCH,
): Promise<PublicFact> {
  const [share] = await ctx.em.execute(
    'select 1 from publish_settings where key = ? and value = ? limit 1',
    [SHARE_IMAGE, uploadId],
  );
  if (share) return { yes: true, until: null };
  const kinds = JSON.stringify([...recordKinds.entries(ctx.app).keys()]);
  let until: Date | null = null;
  let after: string | null = null;
  for (;;) {
    const rows: Holder[] = await ctx.em.execute<Holder[]>(
      `select i.id, i.kind, v.content -> 'fields' as fields from ${CONTENT_SQL.items} i
         join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
         where i.kind in (select jsonb_array_elements_text(?::jsonb))
           and strpos(lower(v.content::text), ?) > 0 and (?::uuid is null or i.id > ?::uuid)
         order by i.id limit ?`,
      [kinds, uploadId, after, after, batch],
    );
    for (const row of rows) {
      const shown = shownAt(ctx.app, { kind: row.kind, fields: row.fields ?? {} });
      const edge = nextChange(shown);
      if (shown.state === 'shown') return { yes: true, until: edge };
      if (edge && (!until || edge < until)) until = edge;
    }
    if (rows.length < batch) return { yes: false, until };
    after = (rows.at(-1) as Holder).id;
  }
}

interface Holder {
  id: string;
  kind: string;
  fields: Record<string, unknown> | null;
}
