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

/**
 * A scene as data for the progress journal: each function in it stands for its source text, which
 * the journal's pinned source tree already holds (a handler such as `onPress` is never called while
 * a picture is drawn). Anything else that is not plain (a class instance, an accessor, a cycle) is
 * left as it is, so `plainData` still refuses it; so is a bound or built-in function.
 */
export function sceneData(value: unknown, ancestors = new Set<object>()): unknown {
  if (typeof value === 'function') {
    const source = String(value);
    // A bound or built-in function has no source to tell two apart.
    return source.includes('[native code]') ? value : { function: source };
  }
  if (typeof value !== 'object' || value === null || ancestors.has(value)) return value;
  const array = Array.isArray(value);
  if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return value;
  const fields = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(fields).filter((key) => !array || key !== 'length');
  if (
    keys.some(
      (key) => typeof key !== 'string' || !fields[key]?.enumerable || !('value' in fields[key]),
    )
  )
    return value;
  ancestors.add(value);
  const copy = array
    ? (value as unknown[]).map((item) => sceneData(item, ancestors))
    : Object.fromEntries(
        keys.map((key) => [key, sceneData(fields[key as string]?.value, ancestors)]),
      );
  ancestors.delete(value);
  return copy;
}
