import { lockVersions } from '@buffcore/modules/content';
import { deleteUpload, lockUpload } from '@buffcore/modules/uploads';
import type { Ctx, JobDef } from '@buffcore/server';
import { MediaEntity } from './entities.ts';
import { referencedAnywhere } from './references.ts';

/** The job that deletes a content medium nothing keeps any more, file and all. */
export const FORGET_MEDIA_JOB = 'publish.forget_media';

/**
 * Delete an upload of kind `content_media` that nothing keeps: it isn't in the library and no
 * version of any content item holds its ID. It runs as publish, so uploads deletes it only within
 * publish's grant (`uploads: ['content_media']`); the files go in uploads' own job after. Content's
 * versions are share-locked first, so a save under way is seen and none adds a reference meanwhile.
 */
export async function forgetMedia(payload: unknown, ctx: Ctx): Promise<void> {
  const { uploadId } = payload as { uploadId: string };
  await lockVersions(ctx.em);
  // The upload's row first, so an `addMedia` under way is seen and none starts meanwhile.
  await lockUpload(ctx.em, uploadId);
  if (await ctx.em.count(MediaEntity, { uploadId })) return;
  if (await referencedAnywhere(ctx.em, uploadId)) return;
  const result = await deleteUpload(ctx, uploadId);
  if ('refused' in result && result.refused === 'forbidden')
    throw new Error(
      `Publish may not delete upload ${uploadId}: grant it uploads: ['content_media']`,
    );
}

export const mediaJobs: JobDef[] = [{ name: FORGET_MEDIA_JOB, run: forgetMedia }];
