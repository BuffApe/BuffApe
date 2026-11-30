import type { EntityManager } from '@buffcore/db';
import { Upload } from './entities.ts';

/** Used by an authorized part move, through its transaction. Profile uploads never move. */
export async function moveUpload(
  em: EntityManager,
  id: string,
  fromAccountId: string,
  toAccountId: string,
): Promise<boolean> {
  return (
    (await em.nativeUpdate(
      Upload,
      { id, accountId: fromAccountId, profileId: null },
      { accountId: toAccountId },
    )) === 1
  );
}
