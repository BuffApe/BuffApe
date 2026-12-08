// A look the studio shows before it is the product's theme: what it changes from the starter it
// extends, small enough to travel in a scene's address, and that starter with it put back.
import type { Theme } from './theme.ts';

/** A look, as the starter it extends and every value it changes (objects one key at a time). */
export interface LookChange {
  base: string;
  change: Record<string, unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function difference(from: unknown, to: unknown): unknown {
  if (!isObject(from) || !isObject(to))
    return JSON.stringify(from) === JSON.stringify(to) ? undefined : to;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(to)) {
    const changed = difference(from[key], to[key]);
    if (changed !== undefined) out[key] = changed;
  }
  return Object.keys(out).length ? out : undefined;
}

function merged(base: unknown, change: unknown): unknown {
  if (!isObject(base) || !isObject(change)) return change === undefined ? base : change;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(change)) out[key] = merged(base[key], value);
  return out;
}

/** What `look` changes from `base`, the starter it extends. */
export function lookChange(look: Theme, base: Theme): LookChange {
  return { base: base.key, change: (difference(base, look) as Record<string, unknown>) ?? {} };
}

/** The look again: `base` with `change` put back. */
export function applyLookChange(base: Theme, change: Record<string, unknown>): Theme {
  return merged(base, change) as Theme;
}
