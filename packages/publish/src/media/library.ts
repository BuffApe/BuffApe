import type { UploadStatus } from '@buffcore/contracts/uploads';
import type { EntityManager } from '@buffcore/db';
import { lockUpload, UPLOADS_SQL } from '@buffcore/modules/uploads';
import { type Ctx, has, notFound } from '@buffcore/server';
import { MediaEntity } from './entities.ts';
import { notMedia } from './errors.ts';
import { mediaId } from './references.ts';
import { type MediaUse, mediaUses } from './usage.ts';

/**
 * The media library on `uploads` (contract 4): uploads of kind `content_media`, each added once
 * with its alt text. The files, their account, their type and how long they stay are the uploads
 * module's; the library keeps only what describes them. Content media belong to the product: the
 * product's `content_media` kind keeps them until removed (`keepDays: null`), and any operator
 * with the writer role or higher adds and uses them (the routes' roles, `CONTENT_ACTIONS`). An
 * upload that is gone is no longer listed, and the daily retention removes its library row
 * (`mediaPrivacy`).
 */

/** The upload kind media are stored as. */
export const MEDIA_UPLOAD_KIND = 'content_media';

export interface MediaItem {
  uploadId: string;
  alt: string;
  /** A picture that only decorates: it needs no alt text (its alt is empty). */
  decorative: boolean;
  title: string | null;
  /** The stored file's media type, from uploads. */
  type: string;
  status: UploadStatus;
  /** The processed file's size in bytes; null until it is processed. */
  size: number | null;
  createdAt: string;
  /** How many records use it, and which: their drafts and live versions. */
  usedBy: { count: number; records: MediaUse[] };
}

interface UploadFacts {
  id: string;
  type: string;
  status: UploadStatus;
  bytes: string | number | null;
}

/** The uploads behind library rows that are still there: their type, status and size. */
async function uploadsOf(em: EntityManager, ids: string[]) {
  if (!ids.length) return new Map<string, UploadFacts>();
  const rows = await em.execute<UploadFacts[]>(
    `select id, type, status, bytes from ${UPLOADS_SQL} u
     where id = any(array[?]::uuid[]) and kind = ? and delete_after > now()`,
    [ids, MEDIA_UPLOAD_KIND],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/** Refused when the product has no uploads: the library has nothing to keep. */
export function needUploads(ctx: Ctx): void {
  if (!has(ctx.app, 'uploads')) throw notMedia;
}

/** A description as kept: a decorative picture's alt is empty. */
const described = (input: { alt: string; decorative?: boolean | undefined }) => ({
  alt: input.decorative ? '' : input.alt.trim(),
  decorative: Boolean(input.decorative),
});

/**
 * Backs `upload_media`: add an upload of kind `content_media` to the library, with its alt text
 * or marked decorative. Adding it again replaces its description.
 */
export async function addMedia(
  ctx: Ctx,
  input: {
    uploadId: string;
    alt: string;
    title?: string | undefined;
    decorative?: boolean | undefined;
  },
): Promise<MediaItem> {
  needUploads(ctx);
  const id = mediaId(input.uploadId);
  const { alt, decorative } = described(input);
  // A share lock on the upload: a deletion under way (`forgetMedia`) finishes first and is seen.
  await ctx.em.transactional(async (em) => {
    await lockUpload(em, id, 'share');
    if (!(await uploadsOf(em, [id])).size) throw notMedia;
    await em.execute(
      `insert into publish_media (id, upload_id, alt, decorative, title, created_at)
       values (gen_random_uuid(), ?, ?, ?, ?, now())
       on conflict (upload_id) do update
         set alt = excluded.alt, decorative = excluded.decorative, title = excluded.title`,
      [id, alt, decorative, input.title?.trim() || null],
    );
  });
  return (await listMedia(ctx, { uploadId: id }))[0] as MediaItem;
}

/**
 * Backs `list_media`. The library, newest first: each upload with its alt text, type, size and
 * where it is used. With `missingAlt`, only those with no alt text that aren't decorative; with
 * `uploadId`, only that one.
 */
export async function listMedia(
  ctx: Ctx,
  query: { missingAlt?: boolean; uploadId?: string } = {},
): Promise<MediaItem[]> {
  needUploads(ctx);
  const rows = await ctx.em.find(
    MediaEntity,
    {
      ...(query.missingAlt ? { alt: '', decorative: false } : {}),
      ...(query.uploadId ? { uploadId: mediaId(query.uploadId) } : {}),
    },
    { orderBy: { createdAt: 'desc', id: 'desc' } },
  );
  const uploads = await uploadsOf(
    ctx.em,
    rows.map((r) => r.uploadId),
  );
  const uses = await mediaUses(ctx.app, ctx.em, query.uploadId);
  return rows.flatMap((row) => {
    const upload = uploads.get(row.uploadId);
    if (!upload) return [];
    const records = uses.get(row.uploadId) ?? [];
    return [
      {
        uploadId: row.uploadId,
        alt: row.alt,
        decorative: row.decorative,
        title: row.title ?? null,
        type: upload.type,
        status: upload.status,
        // Postgres answers a bigint as text.
        size: upload.bytes === null ? null : Number(upload.bytes),
        createdAt: row.createdAt.toISOString(),
        usedBy: { count: records.length, records },
      },
    ];
  });
}

/** Media with no alt text that aren't decorative: the library's list of what to describe. */
export const listMissingAlt = (ctx: Ctx) => listMedia(ctx, { missingAlt: true });

/**
 * Backs `set_media_alt`: set a medium's alt text, or mark it decorative (empty alt on a picture
 * that isn't decorative puts it back on the missing-alt list). It changes the library's
 * description, the default a new image block takes; image blocks already placed keep their own.
 */
export async function setAltText(
  ctx: Ctx,
  uploadId: string,
  input: { alt: string; decorative?: boolean | undefined },
): Promise<MediaItem> {
  needUploads(ctx);
  const id = mediaId(uploadId);
  const changed = await ctx.em.nativeUpdate(MediaEntity, { uploadId: id }, described(input));
  const [item] = changed ? await listMedia(ctx, { uploadId: id }) : [];
  if (!item) throw notFound();
  return item;
}
