import { type Ctx, enqueue, extensionHandlerOf } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { recordAudit } from '../audit/index.ts';
import { Upload } from './entities.ts';
import { uploadKeys } from './files.ts';

/** The job that removes a deleted upload's files, queued in the deletion's transaction. */
export const REMOVE_FILES_JOB = 'uploads.remove_files';

export type DeleteUploadResult = { deleted: true } | { refused: 'forbidden' | 'gone' };

/**
 * Delete an upload, as an extension, within its handler's grant and transaction (as
 * `storeUpload` stores one): only an upload of a kind the extension's grant names, and of the
 * account the handler was bound to, if any. The row goes in the caller's transaction, with an
 * audit line; the files go in a job queued in it, so a deletion that rolls back keeps them.
 */
export async function deleteUpload(ctx: Ctx, id: string): Promise<DeleteUploadResult> {
  const handler = extensionHandlerOf(ctx);
  if (!handler) return { refused: 'forbidden' };
  const grant = ctx.app.composition.extensions.get(handler.key);
  await ctx.em.execute('select id from uploads where id = ? for update', [id]);
  const row = await ctx.em.findOne(Upload, { id }, { refresh: true });
  if (!row) return { refused: 'gone' };
  if (!grant?.uploads?.includes(row.kind)) return { refused: 'forbidden' };
  if (row.accountId && handler.accountId !== undefined && handler.accountId !== row.accountId)
    return { refused: 'forbidden' };
  await ctx.em.nativeDelete(Upload, { id });
  await enqueue(ctx, REMOVE_FILES_JOB, { keys: uploadKeys(id) }, { key: id });
  await recordAudit(
    ctx,
    {
      action: 'delete_upload',
      objectType: row.accountId ? 'account' : 'upload',
      objectId: row.accountId ?? id,
      result: 'ok',
      detail: { extension: handler.key, kind: row.kind, uploadId: id },
    },
    ctx.em,
  );
  return { deleted: true };
}

/** The job: remove the files. A failure fails the job, which is tried again. */
export async function removeUploadFiles(payload: unknown, ctx: Ctx): Promise<void> {
  const storage = createStorage(ctx.app.env);
  for (const key of (payload as { keys: string[] }).keys) await storage.remove(key);
}
