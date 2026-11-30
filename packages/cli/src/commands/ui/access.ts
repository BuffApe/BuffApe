import type { Right, Viewer } from '@buffcore/contracts/workbench';

export type ReadRight = Extract<Right, `read:${string}`>;
export type Access = true | ReadRight | 'own';

/** Missing classifications stay private, even when a caller supplies extra runtime fields. */
export function canRead(viewer: Viewer | undefined, access: Access = 'own'): boolean {
  if (viewer?.own === true) return true;
  if (access === true) return true;
  return (
    access !== 'own' && !!viewer && (viewer.rights === 'all' || viewer.rights.includes(access))
  );
}

export function readableFields<T extends object>(
  body: T,
  viewer: Viewer | undefined,
  access: Record<keyof T, Access>,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(body).filter(([key]) =>
      canRead(viewer, Object.hasOwn(access, key) ? access[key as keyof T] : 'own'),
    ),
  ) as Partial<T>;
}
