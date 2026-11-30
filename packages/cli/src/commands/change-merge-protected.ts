import { join } from 'node:path';
import { protectedPaths } from './agents/files.ts';
import { fallen } from './agents/floors.ts';
import { heldPaths } from './agents/held.ts';
import { mergeLocale, t } from './change-merge.en.ts';
import { type MergeGit, type MergeResult, type MergeTools, refuse } from './change-merge.ts';
import { shownFiles } from './shown-files.ts';
import { literalProtection } from './ui/autopilot-protection.ts';

/** The configs whose coverage floors `ape agents held` compares (agents/floors.ts), in any case. */
const FLOORS = /(^|\/)vitest\.config\.m?ts$/i;
/** Line breaks, which the matcher's `.` does not cross: a name is also matched with `?` for them. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
/**
 * Every read from the repository's top, as committed: no replaced objects, and no configuration
 * (a person's, the repository's or the system's) that narrows or rewrites what it lists.
 */
const AS_COMMITTED = [
  '--no-replace-objects',
  '-c',
  'diff.relative=false',
  '-c',
  'core.quotePath=false',
];
const DIFF = [
  'diff',
  '--no-relative',
  '--no-ext-diff',
  '--no-textconv',
  '--ignore-submodules=none',
];

/**
 * Every path `from`..`to` changes, renames as two. With `--name-status` each record starts with
 * its status letter, so the tool's trim never reaches a name.
 */
async function changedPaths(git: MergeGit, top: string, [from, to]: [string, string]) {
  const args = [...AS_COMMITTED, ...DIFF, '-z', '--name-status', '--no-renames', from, to];
  return (await git(top, args)).split('\0').filter((_field, index) => index % 2 === 1);
}

/** What one range holds: its protected paths, then its configs whose floors fall. */
async function heldIn(git: MergeGit, top: string, patterns: string[], range: [string, string]) {
  const changed = await changedPaths(git, top, range);
  const blob = (ref: string, path: string) =>
    git(top, [...AS_COMMITTED, 'cat-file', 'blob', `${ref}:${path}`]).catch(() => '');
  const held = changed.filter(
    (name) => heldPaths(patterns, [name, name.replace(BREAKS, '?')]).length,
  );
  for (const path of changed.filter((name) => FLOORS.test(name))) {
    const falls = fallen(await blob(range[0], path), await blob(range[1], path));
    if (falls.length) held.push(`${path}: ${falls.join(', ')}`);
  }
  return held;
}

/**
 * The merge's own hold, on every door: what each range changes on a protected path,
 * or the coverage floors it lowers, by the list in main's committed `buffcore.config.ts` (at
 * `main`, read as text, never run). The branch's copy of the list and its hooks never decide; a
 * missing or unreadable list holds every merge. Only `tools.approved`, given the names as Git
 * wrote them, lets a held change pass.
 */
export async function protectedRefusal(
  root: string,
  offset: string,
  main: string,
  tools: MergeTools,
  ...ranges: [string, string][]
): Promise<(MergeResult & { ok: false }) | undefined> {
  const top = await tools.git(root, ['rev-parse', '--show-toplevel']);
  const config = join(offset, 'buffcore.config.ts').replaceAll('\\', '/');
  const list = await tools
    .git(top, [...AS_COMMITTED, 'cat-file', 'blob', `${main}:${config}`])
    .then(
      (source) => literalProtection(source, []),
      () => undefined,
    );
  if (!list) return refuse('held', 'change.merge.protection');
  const patterns = protectedPaths({ protected: list, hidden: [], owners: [] }, config);
  const found = new Set<string>();
  for (const range of ranges)
    for (const name of await heldIn(tools.git, top, patterns, range)) found.add(name);
  const held = [...found];
  if (!held.length || (await tools.approved?.(held))) return;
  const more = (count: number) => t('change.merge.more', { count });
  return {
    ok: false,
    reason: 'held',
    detail: t('change.merge.protected', { files: shownFiles(held, mergeLocale(), more) }),
  };
}
