// IDs the console puts in an address: only a well-formed ID, always encoded. One taken from the
// page's address, a pasted block or a reply that isn't an ID makes no request at all.
import { zId } from '@buffcore/contracts';

/** Whether a value is an ID (a UUID). */
export const isId = (value: unknown): value is string => zId.safeParse(value).success;

/** `path` with `:name` filled by an ID, encoded; null when the value isn't an ID. */
export function idPath(path: string, name: string, value: unknown): string | null {
  return isId(value) ? path.replace(`:${name}`, encodeURIComponent(value)) : null;
}
