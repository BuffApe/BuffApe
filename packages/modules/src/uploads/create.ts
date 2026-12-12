import type { Upload as UploadDto } from '@buffcore/contracts/uploads';
import { uuidv7 } from '@buffcore/db';
import { type Ctx, enqueue } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import type { UploadOwner } from './access.ts';
import { type UploadFile, type UploadKind, uploadsConfig } from './config.ts';
import { KEEP_FOREVER, toUpload, Upload, type UploadRow } from './entities.ts';
import { originalKey } from './files.ts';
import { PROCESS_JOB } from './process.ts';

const DAY_MS = 86_400_000;

export class UploadStorageUnavailable extends Error {
  constructor() {
    super('Upload storage is unavailable');
  }
}

/** Put the original before any database writes. A failed put may have reached the store. */
async function putOriginal(ctx: Ctx, id: string, file: UploadFile) {
  const key = originalKey(id);
  let storage: ReturnType<typeof createStorage> | undefined;
  try {
    storage = createStorage(ctx.app.env);
    await storage.put(key, file.bytes, { type: file.type });
  } catch {
    await storage?.remove(key).catch(() => undefined);
    throw new UploadStorageUnavailable();
  }
  return () => storage.remove(key).catch(() => undefined);
}

/** Store an admitted file, create its row and queue its processing on the caller's manager. */
export async function createUpload(
  ctx: Ctx,
  kind: string,
  owner: UploadOwner,
  file: UploadFile,
): Promise<UploadDto> {
  const { keepDays } = uploadsConfig(ctx.app).kinds[kind] as UploadKind;
  const id = uuidv7();
  const remove = await putOriginal(ctx, id, file);
  const now = new Date();
  try {
    const row: UploadRow = {
      id,
      accountId: owner.accountId,
      profileId: owner.profileId,
      kind,
      status: 'waiting',
      type: file.type,
      createdAt: now,
      deleteAfter: keepDays === null ? KEEP_FOREVER : new Date(now.getTime() + keepDays * DAY_MS),
      bytes: null,
      uploadedBy: owner.uploadedBy ?? null,
    };
    await ctx.em.insert(Upload, row);
    await enqueue(ctx, PROCESS_JOB, { uploadId: id }, { key: id });
    const transaction = ctx.em.getTransactionContext();
    if (transaction) {
      ctx.em.getEventManager().registerSubscriber({
        // Before rollback also covers transactions whose connection a timed-out hook lost.
        beforeTransactionRollback: async (event) => {
          if (event.em === ctx.em && event.transaction === transaction) await remove();
        },
      });
    }
    return toUpload(row);
  } catch (error) {
    await ctx.em.nativeDelete(Upload, { id }).catch(() => undefined);
    await remove();
    throw error;
  }
}
