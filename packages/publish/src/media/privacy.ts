import { CONTENT_SQL } from '@buffcore/modules/content';
import { onRetention } from '@buffcore/modules/privacy';
import { UPLOADS_SQL, uploadKindNeeds } from '@buffcore/modules/uploads';
import { type Contribution, type Ctx, enqueue, has } from '@buffcore/server';
import { FORGET_MEDIA_JOB } from './forget.ts';
import { MEDIA_UPLOAD_KIND } from './library.ts';

/**
 * The library's part of privacy, following uploads'. Content media belong to the product, not to
 * an account: uploads keeps them through any account's deletion and forgets who uploaded them.
 * A library row holds an upload's ID, its alt text and title, which describe a picture and are
 * nobody's personal data, so there is nothing to export or delete here. Each day, the rows whose
 * upload is gone go, and each content medium nothing keeps (not in the library and held by no
 * version) a day after its upload is queued for deletion, file and all.
 */
export async function forgetGoneMedia(ctx: Ctx): Promise<void> {
  if (!has(ctx.app, 'uploads')) return;
  await ctx.em.execute(
    `delete from publish_media m where not exists (select 1 from ${UPLOADS_SQL} u where u.id = m.upload_id)`,
  );
  const unkept = await ctx.em.execute<{ id: string }[]>(
    `select u.id from ${UPLOADS_SQL} u
     where u.kind = ? and u.created_at < now() - interval '1 day'
       and not exists (select 1 from publish_media m where m.upload_id = u.id)
       and not exists (select 1 from ${CONTENT_SQL.versions} v
         where strpos(lower(v.content::text), u.id::text) > 0)`,
    [MEDIA_UPLOAD_KIND],
  );
  for (const { id } of unkept) await enqueue(ctx, FORGET_MEDIA_JOB, { uploadId: id }, { key: id });
}

export const mediaPrivacy: Contribution[] = [
  onRetention.add(forgetGoneMedia),
  // The product must declare `content_media` as its own, kept until removed, or it doesn't start.
  uploadKindNeeds.add({
    'publish.media': { kind: MEDIA_UPLOAD_KIND, owner: 'product', keepDays: null },
  }),
];
