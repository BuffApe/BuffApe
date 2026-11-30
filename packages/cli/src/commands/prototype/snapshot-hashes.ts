import { createHash } from 'node:crypto';

export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const sha256Pattern = /^[a-f0-9]{64}$/;

/** Only values that survive a JSON round trip can identify results from an earlier run. */
export function plainData(value: unknown, ancestors = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (typeof value !== 'object' || ancestors.has(value)) return false;
  const array = Array.isArray(value);
  if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return false;
  const keys = Reflect.ownKeys(value).filter((key) => !array || key !== 'length');
  if (array && keys.length !== value.length) return false;
  ancestors.add(value);
  const plain = keys.every((key, index) => {
    if (typeof key !== 'string' || (array && key !== String(index))) return false;
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field?.enumerable && 'value' in field && plainData(field.value, ancestors);
  });
  ancestors.delete(value);
  return plain;
}
