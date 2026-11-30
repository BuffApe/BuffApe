import { randomBytes } from 'node:crypto';
import { p } from '@mikro-orm/postgresql';

/** A UUIDv7: time-ordered, so new rows sort by creation and index well. */
export function uuidv7(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = 0x70 | ((bytes[6] as number) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] as number) & 0x3f);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The `id` column of an entity: a UUID primary key, a UUIDv7 made when the row is created unless
 * the code sets one. The database sees a plain `uuid` primary key, so a migration needs no change.
 *
 *     defineEntity({ name: 'Note', properties: { id: primaryId(), … } })
 */
export const primaryId = () =>
  p
    .uuid()
    .primary()
    .onCreate(() => uuidv7());
