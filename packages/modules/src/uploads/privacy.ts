import type { Contribution, Ctx } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
} from '../privacy/index.ts';
import { toUpload, Upload } from './entities.ts';
import { processedKey, uploadKeys } from './files.ts';
import { countOrphanOriginals } from './orphans.ts';

/**
 * Uploads' part of privacy. An export lists the account's uploads and their processed files.
 * Deleting a subject (a profile) or an account deletes its uploads' rows inside the deletion's transaction
 * and answers their storage keys, which the privacy module removes once it commits. Each day,
 * uploads past their day go, files first, so a failure leaves the row to try again tomorrow, and
 * originals that have no row (a handler rolled back after storing one) are counted, not removed
 * (`ape uploads orphans`).
 */
export const privacyHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(
      Upload,
      { accountId, deleteAfter: { $gt: new Date() } },
      { orderBy: { id: 'asc' } },
    );
    const ready = rows.filter((r) => r.status === 'ready');
    return {
      json: { 'uploads/uploads.json': rows.map(toUpload) },
      files: Object.fromEntries(
        ready.map((r) => [`uploads/files/${r.id}.${extensionOf(r.type)}`, processedKey(r.id)]),
      ),
    };
  }),
  // An upload's `profileId` is the subject it is about.
  onDeleteSubject.add(async (ctx, { id }) => ({
    storageKeys: await deleteRows(ctx, 'profile_id', id),
  })),
  onDeleteAccount.add(async (ctx, { accountId }) => ({
    storageKeys: await deleteRows(ctx, 'account_id', accountId),
  })),
  onRetention.add(async (ctx) => {
    // First, and whatever it does, the expired uploads below still go: it only counts.
    try {
      await countOrphanOriginals(ctx, createStorage(ctx.app.env));
    } catch (error) {
      ctx.log.error({ error: String(error) }, 'upload originals could not be counted');
    }
    const due = await ctx.em.find(
      Upload,
      { deleteAfter: { $lte: new Date() } },
      { fields: ['id'], orderBy: { id: 'asc' } },
    );
    if (!due.length) return;
    const storage = createStorage(ctx.app.env);
    for (const { id } of due) {
      for (const key of uploadKeys(id)) await storage.remove(key);
      await ctx.em.nativeDelete(Upload, { id });
    }
  }),
];

/** Delete the rows in one statement, answering both storage keys of each. */
async function deleteRows(ctx: Ctx, column: 'account_id' | 'profile_id', id: string) {
  const rows = await ctx.em.execute<{ id: string }[]>(
    `delete from uploads where ${column} = ? returning id`,
    [id],
  );
  return rows.flatMap((r) => uploadKeys(r.id));
}

/** A file name's extension from its media type: `image/jpeg` → `jpeg`, `image/svg+xml` → `svg`. */
export function extensionOf(type: string): string {
  const subtype =
    type
      .split('/')[1]
      ?.split('+')[0]
      ?.replace(/[^a-z0-9]/g, '') ?? '';
  return subtype.slice(0, 10) || 'bin';
}
