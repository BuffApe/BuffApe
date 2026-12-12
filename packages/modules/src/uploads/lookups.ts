import type { EntityManager } from '@buffcore/db';
import { Upload } from './entities.ts';

/**
 * Lock an upload's row until the caller's transaction ends: `update` to change or delete it
 * (a deletion waits for those holding it), `share` to read it while it can't be deleted.
 */
export async function lockUpload(
  em: EntityManager,
  id: string,
  mode: 'update' | 'share' = 'update',
): Promise<void> {
  // The mode goes into the SQL text: only these two, whatever a caller passes at run time.
  if (mode !== 'update' && mode !== 'share') throw new Error(`lockUpload: no lock mode ${mode}`);
  await em.execute(`select id from uploads where id = ? for ${mode}`, [id]);
}

/** An upload's current scope, or null when gone. `lock` holds its row in the caller's transaction. */
export async function findUpload(
  em: EntityManager,
  id: string,
  options: { lock?: boolean } = {},
): Promise<{ accountId: string | null; profileId: string | null; kind: string } | null> {
  if (options.lock) await lockUpload(em, id);
  const upload = await em.findOne(Upload, { id }, { refresh: true });
  return (
    upload && {
      accountId: upload.accountId ?? null,
      profileId: upload.profileId ?? null,
      kind: upload.kind,
    }
  );
}

/**
 * Uploads' rows as another package's SQL may join them (publish's media library): a subquery with
 * `id`, `kind`, `type`, `status`, `bytes`, `created_at` and `delete_after`.
 */
export const UPLOADS_SQL =
  '(select id, kind, type, status, bytes, created_at, delete_after from uploads)';
