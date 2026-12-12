import type { Ctx } from '@buffcore/server';
import { createStorage, type Storage } from '@buffcore/storage';
import { type UploadFile, type UploadKind, type UploadRef, uploadsConfig } from './config.ts';
import { Upload, type UploadRow } from './entities.ts';
import { originalKey, processedKey, uploadKeys } from './files.ts';

/** The job that processes one upload, queued once by the upload route. */
export const PROCESS_JOB = 'uploads.process';

/**
 * Process an upload once, on the worker, as the person who uploaded it: take it from `waiting`
 * to `processing` (only the run that does so goes on, so the product's processor runs once), run
 * the processor on the original, store what it answers, delete the original, and mark it ready.
 * Any failure keeps no file and marks it failed (it is never processed again), then reaches
 * Operations › Errors. An upload deleted meanwhile (its account or profile) keeps no file. Its
 * writes commit as it goes, on an entity manager of its own, so its failed mark stays though the
 * job fails; a second run of the job finds it no longer waiting.
 */
export async function processUpload(payload: unknown, job: Ctx): Promise<void> {
  const ctx: Ctx = { ...job, em: job.em.fork() };
  const { uploadId } = payload as { uploadId: string };
  const processing = { id: uploadId, status: 'processing' as const };
  const claimed = await ctx.em.nativeUpdate(
    Upload,
    { id: uploadId, status: 'waiting' },
    { status: 'processing' },
  );
  const row = claimed ? await ctx.em.findOne(Upload, processing) : null;
  if (!row) return;
  const storage = createStorage(ctx.app.env);
  try {
    const processed = await run(ctx, storage, row);
    await storage.put(processedKey(row.id), processed.bytes, { type: processed.type });
    await storage.remove(originalKey(row.id));
    const ready = await ctx.em.nativeUpdate(Upload, processing, {
      status: 'ready',
      type: processed.type,
      bytes: processed.bytes.byteLength,
    });
    if (!ready) await storage.remove(processedKey(row.id));
  } catch (error) {
    for (const key of uploadKeys(row.id)) await storage.remove(key).catch(() => undefined);
    await ctx.em.nativeUpdate(Upload, processing, { status: 'failed' });
    throw error;
  }
}

/** The product's processor on the original; what it answers must be a file. */
async function run(ctx: Ctx, storage: Storage, row: UploadRow): Promise<UploadFile> {
  const kind = uploadsConfig(ctx.app).kinds[row.kind];
  if (!kind) throw new Error(`Upload kind "${row.kind}" isn't declared anymore`);
  const original = await storage.get(originalKey(row.id));
  if (!original) throw new Error(`Upload ${row.id} has no original to process`);
  const bytes = new Uint8Array(await new Response(original).arrayBuffer());
  const { id, accountId } = row;
  const upload = {
    id,
    kind: row.kind,
    accountId: accountId ?? null,
    profileId: row.profileId ?? null,
  };
  const answer = await runProcessor(kind, { bytes, type: row.type }, ctx, upload);
  if (!(answer?.bytes instanceof Uint8Array) || typeof answer.type !== 'string' || !answer.type) {
    throw new Error(`The "${row.kind}" processor answered no file for upload ${row.id}`);
  }
  return { bytes: answer.bytes, type: answer.type.toLowerCase() };
}

/** Processor errors can quote the file they read. The worker reports only the upload reference. */
async function runProcessor(
  kind: UploadKind,
  file: UploadFile,
  ctx: Ctx,
  upload: UploadRef,
): Promise<UploadFile> {
  try {
    return await kind.process(file, ctx, upload);
  } catch {
    throw new Error(`The "${upload.kind}" processor failed for upload ${upload.id}`);
  }
}
