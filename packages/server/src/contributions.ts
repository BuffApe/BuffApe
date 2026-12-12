import type { ModuleManifest } from './module.ts';
import { type Contribution, checkOf, composedCheckOf, KERNEL, ownerOf } from './registry.ts';

/** What one package added to one registry or hook point, by key (a hook point's key is the package's). */
export interface ContributionLine {
  from: string;
  to: string;
  keys: readonly string[];
}

export interface MergedContributions {
  /** Each registry's and hook point's entries, by name, in composition order. */
  registries: ReadonlyMap<string, ReadonlyMap<string, unknown>>;
  contributions: readonly ContributionLine[];
  /** Contributions to a package that isn't composed: optional cooperation, shown in `ape manifest`. */
  skipped: readonly ContributionLine[];
}

/** A module's purposes by key: a list, so a key in it twice is caught here. */
function purposesOf(m: ModuleManifest): Contribution {
  const entries: Record<string, unknown> = {};
  for (const purpose of m.purposes ?? []) {
    if (Object.hasOwn(entries, purpose.key)) {
      throw new Error(
        `"${purpose.key}" in "ai.purposes" is added twice by "${m.key}": add it once.`,
      );
    }
    entries[purpose.key] = purpose;
  }
  return { to: 'ai.purposes', entries };
}

/**
 * A manifest's own fields, read as contributions to their owners' registries: `purposes` to
 * `ai.purposes`, `services` and `switches` to `ops.services` and `ops.switches`.
 */
export function fieldContributions(m: ModuleManifest): Contribution[] {
  const out: Contribution[] = [];
  if (m.purposes?.length) out.push(purposesOf(m));
  if (m.services) out.push({ to: 'ops.services', entries: m.services });
  if (m.switches) out.push({ to: 'ops.switches', entries: m.switches });
  return out;
}

/**
 * One package's contributions, as entries by key. A manifest's `hooks` answer only the kernel's
 * own hook points (`server.*`); a package's are answered through its handle in `contributes`.
 */
function linesOf(m: ModuleManifest) {
  const hooks = Object.entries(m.hooks ?? {}).map(([to, answer]) => {
    if (ownerOf(to) !== KERNEL) {
      throw new Error(
        `"${m.key}" answers "${to}" in hooks, which take only the kernel's (server.*): answer it in contributes, with the handle "${ownerOf(to)}" exports.`,
      );
    }
    return { to, answer };
  });
  return [...fieldContributions(m), ...(m.contributes ?? []), ...hooks].map((c) => ({
    to: c.to,
    entries: 'entries' in c ? c.entries : { [m.key]: c.answer },
  }));
}

/** Each merged entry its owner's composed check refuses (one naming an entry no package added). */
function checkComposed(
  registries: ReadonlyMap<string, ReadonlyMap<string, unknown>>,
  from: ReadonlyMap<string, string>,
) {
  for (const [to, merged] of registries) {
    const check = composedCheckOf(to);
    if (!check) continue;
    for (const [key, value] of merged) {
      const refused = check(value, key, registries);
      if (refused) {
        const who = from.get(`${to} ${key}`);
        throw new Error(`"${ownerOf(to)}" refuses "${key}" in "${to}" from "${who}": ${refused}.`);
      }
    }
  }
}

/**
 * Merge every package's contributions, in composition order. An entry added twice, or one its
 * owner's check refuses (alone, or once every entry is merged), stops the start, naming the
 * packages; a contribution to a package that isn't composed is skipped.
 */
export function mergeContributions(modules: readonly ModuleManifest[]): MergedContributions {
  const composed = new Set([KERNEL, ...modules.map((m) => m.key)]);
  const registries = new Map<string, Map<string, unknown>>();
  const from = new Map<string, string>();
  const contributions: ContributionLine[] = [];
  const skipped: ContributionLine[] = [];
  for (const m of modules) {
    for (const { to, entries } of linesOf(m)) {
      const line = { from: m.key, to, keys: Object.keys(entries) };
      if (!composed.has(ownerOf(to))) {
        skipped.push(line);
        continue;
      }
      contributions.push(line);
      const merged = registries.get(to) ?? new Map<string, unknown>();
      registries.set(to, merged);
      for (const [key, value] of Object.entries(entries)) {
        const prior = from.get(`${to} ${key}`);
        if (prior) {
          const who = prior === m.key ? `twice by "${m.key}"` : `by "${prior}" and "${m.key}"`;
          throw new Error(`"${key}" in "${to}" is added ${who}: rename one.`);
        }
        const refused = checkOf(to)?.(value, key);
        if (refused) {
          throw new Error(
            `"${ownerOf(to)}" refuses "${key}" in "${to}" from "${m.key}": ${refused}.`,
          );
        }
        from.set(`${to} ${key}`, m.key);
        merged.set(key, value);
      }
    }
  }
  checkComposed(registries, from);
  return { registries, contributions, skipped };
}
