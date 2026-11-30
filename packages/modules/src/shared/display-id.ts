import { randomInt } from 'node:crypto';
import type { EntityManager } from '@buffcore/db';

/** Unambiguous letters and digits, so people can read a code out loud. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DISPLAY_CODE_LENGTH = 6;

/** `length` random characters from the unambiguous alphabet. */
export const randomCode = (length: number): string =>
  Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function isDisplayCode(code: string): boolean {
  return code.length === DISPLAY_CODE_LENGTH && [...code].every((char) => ALPHABET.includes(char));
}

/**
 * A display ID no row of `entity` has yet: the prefix and six characters, e.g. `IN-7KQ2MD`.
 * Display IDs are short, so it checks and tries again (five times) before giving up.
 */
export async function newDisplayId<E extends { displayId: string }>(
  em: EntityManager,
  entity: Parameters<typeof em.count<E>>[0],
  prefix: string,
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = `${prefix}-${randomCode(DISPLAY_CODE_LENGTH)}`;
    // The ORM can't see `displayId` through the generic; `E` guarantees the column exists.
    if (!(await em.count<E>(entity, { displayId: id } as never))) return id;
  }
  throw new Error('Could not make a unique display ID');
}
