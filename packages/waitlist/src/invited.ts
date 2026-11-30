import type { EntityManager } from '@buffcore/db';
import { EntryEntity } from './entity.ts';

/**
 * Whether this address was invited from the list: for a product whose sign-up lets in only the
 * invited (BuffApe's), checked in its own sign-up step.
 */
export async function isInvited(em: EntityManager, email: string): Promise<boolean> {
  const entry = await em.findOne(
    EntryEntity,
    { email: email.trim().toLowerCase(), invitedAt: { $ne: null } },
    { fields: ['id'] },
  );
  return entry !== null;
}
