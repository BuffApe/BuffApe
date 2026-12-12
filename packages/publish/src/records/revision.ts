import { randomBytes } from 'node:crypto';
import type { EntityManager } from '@buffcore/db';
import { findVersionOrFail } from '@buffcore/modules/content';
import { RevisionEntity } from './entities.ts';
import { draftStale } from './errors.ts';

/**
 * A record draft's revision: 128 random bits, stored with the draft and replaced on every save.
 * It says nothing about the text, so no one can write two texts that share one; a write names the
 * revision its caller read, and any save since makes it stale.
 */
const newRevision = () => randomBytes(16).toString('hex');

/** Give the item's draft a new revision: on every save. */
export async function stampRevision(em: EntityManager, itemId: string, versionId: string) {
  const row = await em.findOne(RevisionEntity, { itemId });
  if (row) em.assign(row, { versionId, revision: newRevision() });
  else em.create(RevisionEntity, { itemId, versionId, revision: newRevision() });
  await em.flush();
}

/** The draft's revision, or null without a draft (or for a draft no save of a record made). */
export async function revisionOf(
  em: EntityManager,
  item: { id: string; draftVersionId?: string | null },
): Promise<string | null> {
  if (!item.draftVersionId) return null;
  const row = await em.findOne(RevisionEntity, { itemId: item.id });
  return row?.versionId === item.draftVersionId ? row.revision : null;
}

/** The item's draft, refused (`draft_stale`) unless it is the version and revision the caller saw. */
export async function seenDraft(
  em: EntityManager,
  item: { id: string; draftVersionId?: string | null },
  seen: { versionId: string | null; revision: string | null },
) {
  if ((item.draftVersionId ?? null) !== seen.versionId) throw draftStale;
  if (!item.draftVersionId) return null;
  if ((await revisionOf(em, item)) !== seen.revision) throw draftStale;
  return findVersionOrFail(em, { id: item.draftVersionId });
}
