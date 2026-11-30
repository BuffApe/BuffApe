import type { EntityManager } from '@buffcore/db';
import { Upload } from './entities.ts';

/** An upload's current scope, or null when gone. `lock` holds its row in the caller's transaction. */
export async function findUpload(
  em: EntityManager,
  id: string,
  options: { lock?: boolean } = {},
): Promise<{ accountId: string; profileId: string | null; kind: string } | null> {
  if (options.lock) await em.execute('select id from uploads where id = ? for update', [id]);
  const upload = await em.findOne(Upload, { id }, { refresh: true });
  return (
    upload && {
      accountId: upload.accountId,
      profileId: upload.profileId ?? null,
      kind: upload.kind,
    }
  );
}
