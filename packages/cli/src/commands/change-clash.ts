import type { ChangeHeader } from './change-file.ts';

const KINDS = [
  ['screens', 'screen'],
  ['tables', 'table'],
  ['services', 'service'],
] as const;

/** Keep each entity's kind, even when a screen and a table have the same name. */
export function clashEntities(a: Pick<ChangeHeader, 'touches'>, b: Pick<ChangeHeader, 'touches'>) {
  return KINDS.flatMap(([field, kind]) =>
    [...new Set(a.touches[field].filter((name) => b.touches[field].includes(name)))]
      .sort()
      .map((name) => ({ kind, name })),
  );
}

/** Shared domain entities clash; modules and append-only registries do not. */
export function clashes(
  a: Pick<ChangeHeader, 'touches'>,
  b: Pick<ChangeHeader, 'touches'>,
): string[] {
  return [...new Set(clashEntities(a, b).map((entity) => entity.name))].sort();
}
