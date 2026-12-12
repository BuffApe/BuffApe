import { lockVersions } from '@buffcore/modules/content';
import { type Ctx, enqueue, notFound } from '@buffcore/server';
import { isShareImage } from '../seo/settings.ts';
import { MediaEntity } from './entities.ts';
import { mediaInUse, mediaIsShareImage } from './errors.ts';
import { FORGET_MEDIA_JOB } from './forget.ts';
import { needUploads } from './library.ts';
import { currentReferences, mediaId, referencedAnywhere } from './references.ts';

/**
 * Backs `remove_media`: take a medium out of the library. Refused, naming them, while the draft or
 * live version of any content item holds its ID in its stored text, whatever its kind or blocks,
 * and while it is the default share image (`set_share_image`).
 * The check runs under a share lock on content's versions in the transaction that removes, so a
 * save under way is seen and none adds a use meanwhile. Its file is deleted (in a job queued in
 * the same transaction) unless an earlier version still holds it, so a roll back or a restore
 * never brings back a broken image; the daily retention deletes it once none does.
 */
export async function removeMedia(ctx: Ctx, uploadId: string): Promise<void> {
  needUploads(ctx);
  const id = mediaId(uploadId);
  await ctx.em.transactional(async (em) => {
    await lockVersions(em);
    // The library's row first, so a share image being set meanwhile is seen (`setShareImage`).
    await em.execute('select id from publish_media where upload_id = ? for update', [id]);
    if (await isShareImage(em, id)) throw mediaIsShareImage;
    const records = await currentReferences(em, id);
    if (records.length) throw mediaInUse(records);
    if (!(await em.nativeDelete(MediaEntity, { uploadId: id }))) throw notFound();
    if (!(await referencedAnywhere(em, id)))
      await enqueue({ ...ctx, em }, FORGET_MEDIA_JOB, { uploadId: id }, { key: id });
  });
}
