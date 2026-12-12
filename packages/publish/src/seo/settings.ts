// The default share image (`set_share_image`): one upload from the media library that every page's
// share card shows when the page names none. While set, media's reference check keeps it: it
// can't be removed, and it is served at its public path like a live page's image.
import type { EntityManager } from '@buffcore/db';
import { UPLOADS_SQL } from '@buffcore/modules/uploads';
import { type Ctx, notFound, PAGE_FILE_TYPES } from '@buffcore/server';
import { changingPages } from '../cache/purge.ts';
import { ALL_PAGES } from '../cache/tags.ts';
import { needUploads } from '../media/library.ts';
import { mediaId } from '../media/references.ts';
import { SettingEntity } from './entities.ts';
import { shareImageRefused } from './errors.ts';

/** The setting's key in `publish_settings`. */
export const SHARE_IMAGE = 'share_image';

/** The default share image's upload ID, or null when none is set. */
export async function defaultShareImage(em: EntityManager): Promise<string | null> {
  const row = await em.findOne(SettingEntity, { key: SHARE_IMAGE });
  return row?.value ?? null;
}

/** Whether the default share image is this upload: media's reference check asks. */
export async function isShareImage(em: EntityManager, uploadId: string): Promise<boolean> {
  return (await defaultShareImage(em)) === mediaId(uploadId);
}

/**
 * Backs `set_share_image`: set the default share image to a medium in the library, or clear it
 * with null. Only a ready PNG, JPEG, GIF, WebP or AVIF can be it (`share_image_refused`). Every page's share card changes, so every kept page is cleared once it commits.
 */
export async function setShareImage(
  ctx: Ctx,
  input: { uploadId: string | null },
): Promise<{ uploadId: string | null }> {
  needUploads(ctx);
  const id = input.uploadId === null ? null : mediaId(input.uploadId);
  await changingPages(ctx, async (em, changed) => {
    if (id === null) await em.nativeDelete(SettingEntity, { key: SHARE_IMAGE });
    else {
      // A share lock on the library's row: a removal under way finishes first and is seen.
      const [held] = await em.execute<{ id: string }[]>(
        'select id from publish_media where upload_id = ? for share',
        [id],
      );
      if (!held) throw notFound();
      // Only a picture the door serves: a raster image, processed (never SVG, never waiting).
      const [upload] = await em.execute<{ type: string; status: string }[]>(
        `select type, status from ${UPLOADS_SQL} u where id = ?`,
        [id],
      );
      const raster = (PAGE_FILE_TYPES as readonly string[]).includes(upload?.type ?? '');
      if (!raster || upload?.status !== 'ready') throw shareImageRefused;
      await em.execute(
        `insert into publish_settings (id, key, value) values (gen_random_uuid(), ?, ?)
         on conflict (key) do update set value = excluded.value`,
        [SHARE_IMAGE, id],
      );
    }
    changed([ALL_PAGES]);
  });
  return { uploadId: id };
}
