import type { ModuleManifest } from './module.ts';
import { BUFFCORE_VERSION, inRange } from './version.ts';

// The first checks of `resolveComposition`: each package once, what it requires composed, BuffCore
// in its range; then the order every list in the app follows.

const requiresOf = (m: ModuleManifest) => m.requires?.modules ?? [];

/** Each key once, each required package composed, this BuffCore in each package's range. */
function checkKeysAndRequires(modules: readonly ModuleManifest[]): void {
  const keys = new Set<string>();
  for (const m of modules) {
    if (keys.has(m.key)) {
      throw new Error(`Module "${m.key}" is listed twice in the composition: list it once.`);
    }
    keys.add(m.key);
  }
  for (const m of modules) {
    for (const needed of requiresOf(m)) {
      if (!keys.has(needed)) {
        throw new Error(
          `Module "${m.key}" needs "${needed}", which isn't in the composition: add "${needed}" (turn its feature on in buffcore.config.ts, or list it).`,
        );
      }
    }
    const range = m.requires?.buffcore;
    if (range && !inRange(BUFFCORE_VERSION, range)) {
      throw new Error(
        `Module "${m.key}" needs BuffCore ${range}; this is ${BUFFCORE_VERSION}: use a release of BuffCore in its range (ape upgrade), or a version of "${m.key}" made for this one.`,
      );
    }
  }
}

/** A cycle among packages that wait on each other, as `a → b → a`. */
function cycleIn(waiting: readonly ModuleManifest[]): string {
  const byKey = new Map(waiting.map((m) => [m.key, m]));
  const path: string[] = [];
  let at = waiting[0]?.key ?? '';
  while (!path.includes(at)) {
    path.push(at);
    // Every waiting package waits on at least one other waiting package.
    at = requiresOf(byKey.get(at) as ModuleManifest).find((k) => byKey.has(k)) ?? '';
  }
  return [...path.slice(path.indexOf(at)), at].join(' → ');
}

/**
 * The packages in composition order: each after the packages it requires, otherwise as listed
 * (BuffCore's first, as `buffcoreModules` returns them, then the product's). Hooks, migrations,
 * seeds and every registry follow it. Throws on a duplicate key, a missing requirement, BuffCore
 * outside a package's range, or requires that form a cycle.
 */
export function orderPackages(modules: readonly ModuleManifest[]): ModuleManifest[] {
  checkKeysAndRequires(modules);
  const waiting = [...modules];
  const placed = new Set<string>();
  const ordered: ModuleManifest[] = [];
  while (waiting.length > 0) {
    const ready = waiting.findIndex((m) => requiresOf(m).every((k) => placed.has(k)));
    if (ready < 0) {
      throw new Error(
        `Modules require each other in a cycle: ${cycleIn(waiting)}. Remove one of these requires.`,
      );
    }
    const [next] = waiting.splice(ready, 1) as [ModuleManifest];
    placed.add(next.key);
    ordered.push(next);
  }
  return ordered;
}
