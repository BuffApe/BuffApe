/**
 * On the turns that write the product's own folder (design and validation at any level;
 * planning and loop on Autopilot), a write aimed at a folder that holds the approval records is
 * refused as well as one into them: `rm -rf prototype`, `cp -r x/. prototype/`, `cp x .`,
 * `git checkout <ref> -- .`, `find prototype … -delete`, `tar -x` or `unzip` into the shell's
 * folder, `Copy-Item -Recurse … prototype`. `prototype` itself takes a single file copied in
 * (`cp design/logo.svg prototype/`); a whole folder copied, moved or linked there could become
 * `prototype/versions`. A patch or an archive that could reach anywhere (`git apply`, `git am`,
 * `patch`, `Expand-Archive`) is refused there outright. Plain Node only: the hook runs it.
 */

import {
  FIND_WRITES,
  GIT_TREE_WRITES,
  programAt,
  segmentsOf,
  TREE_WRITES,
  wordPaths,
} from './approval-writes.ts';
import { programName } from './command-parts.ts';
import { subcommandAt } from './git-words.ts';

/**
 * How far above `prototype/versions` a path lies: 1 for `prototype`, 2 and more for the folders
 * above (`.`, `..`, `/`); nothing when it holds no records. The records' folder is the one below
 * the shell's folder, or the one the shell's folder lies in.
 */
function heightAbove(path: string, cwd: string): number | undefined {
  const { base, segments, could } = segmentsOf(path, cwd);
  const lower = base.map((segment) => segment.toLowerCase());
  const at = lower.findIndex((name, i) => name === 'prototype' && lower[i + 1] === 'versions');
  const folders = [[...base, 'prototype', 'versions']];
  if (at >= 0) folders.push(base.slice(0, at + 2));
  if (lower.at(-1) === 'prototype') folders.push([...base, 'versions']);
  const heights = folders
    .filter(
      (folder) =>
        segments.length < folder.length &&
        segments.every((_, index) => could(index, folder[index] as string)),
    )
    .map((folder) => folder.length - segments.length);
  return heights.length ? Math.max(...heights) : undefined;
}

/** `tar` extracts: `-x…` anywhere, `x…` bundled as its first word, `--extract`, `--get`. */
const tarExtracts = (rest: string[]) =>
  /^[a-zA-Z]*x[a-zA-Z]*$/.test(rest[0] ?? '') ||
  rest.some((word) => /^(?:-[a-zA-Z]*x[a-zA-Z]*|--extract|--get)$/.test(word));

/** The part writes the paths it names: a writing program, git or find writing, `tar -x`. */
function writesPaths(name: string, words: string[], at: number): boolean {
  const rest = words.slice(at + 1);
  if (TREE_WRITES.has(name)) return true;
  if (name === 'find') return rest.some((word) => FIND_WRITES.test(word));
  if (name === 'sed' || name === 'perl')
    return rest.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word));
  if (name === 'git') return GIT_TREE_WRITES.has(subcommandAt(words, at + 1)?.name ?? '');
  if (name === 'tar') return tarExtracts(rest);
  if (name === '7z') return /^[ex]$/i.test(rest[0] ?? '');
  return name === 'unzip';
}

/** An archive unpacked into the shell's folder: `tar -x` without `-C`, `unzip` without `-d`. */
function unpacksHere(name: string, rest: string[]): boolean {
  if (name === 'tar')
    return tarExtracts(rest) && !rest.some((word) => /^(?:-[a-zA-Z]*C|--directory)/.test(word));
  if (name === '7z') return /^[ex]$/i.test(rest[0] ?? '') && !rest.some((w) => /^-o/.test(w));
  // `unzip -l`, `-t`, `-v` and `-Z` list or test, writing nothing.
  return name === 'unzip' && !rest.some((word) => /^-(?:[a-zA-Z]*[ltvZ]|d)/.test(word));
}

/** A patch or an archive whose own contents say where it writes. */
function writesAnywhere(name: string, words: string[], at: number): boolean {
  if (name === 'patch' || name === 'expand-archive') return true;
  if (name !== 'git') return false;
  const sub = subcommandAt(words, at + 1);
  if (sub?.name === 'am') return true;
  // `git apply --check` (or `--stat`, `--numstat`, `--summary`) only reads the patch.
  return (
    sub?.name === 'apply' &&
    !words.slice(sub.at + 1).some((word) => /^--(?:check|stat|numstat|summary)$/.test(word))
  );
}

/** A single file copied in: `cp`, `copy` or `Copy-Item`, nothing recursive. */
function copiesOneFile(name: string, rest: string[]): boolean {
  if (name === 'cp')
    return !rest.some((word) => /^(?:-[a-zA-Z]*[rRa]|--(?:recursive|archive))/.test(word));
  if (['copy', 'copy-item', 'cpi'].includes(name)) return !rest.some((word) => /^-rec/i.test(word));
  return false;
}

/** True when a part writes into, or is aimed at, a folder that holds the approval records. */
export function folderWrite(words: string[], cwd: string): boolean {
  const at = programAt(words);
  const name = programName(words[at] ?? '');
  const rest = words.slice(at + 1);
  if (writesAnywhere(name, words, at)) return true;
  if (unpacksHere(name, rest)) return true;
  if (!writesPaths(name, words, at)) return false;
  const single = copiesOneFile(name, rest);
  return rest.some((word) =>
    wordPaths(word).some((path) => {
      const height = heightAbove(path, cwd);
      return height !== undefined && (height > 1 || !single);
    }),
  );
}

/** A write after `cd` (or `pushd`, `Set-Location`) in the same command: its folder is unknown. */
export const MOVES_FOLDER = new Set([
  'cd',
  'pushd',
  'popd',
  'set-location',
  'sl',
  'push-location',
  'chdir',
]);

/**
 * What a design turn's command could write that the parse cannot place, for the person's card:
 * a write after a `cd` in the same command, a write to a `$variable` path, `bsdtar -x`, and
 * `7z x … -o…` (its folder is fused to the option).
 */
export function folderUnsure(parts: string[][]): boolean {
  let moved = false;
  return parts.some((words) => {
    const at = programAt(words);
    const name = programName(words[at] ?? '');
    const rest = words.slice(at + 1);
    if (MOVES_FOLDER.has(name)) moved = true;
    if (name === 'bsdtar') return tarExtracts(rest);
    if (name === '7z') return /^[ex]$/i.test(rest[0] ?? '');
    if (!writesPaths(name, words, at) && !writesAnywhere(name, words, at)) return false;
    return moved || rest.some((word) => /\$(?!\()\{?\w/.test(word));
  });
}

/** A word that names a folder holding the records (a pipe's source, for the fallback). */
export const holdsRecords = (word: string, cwd: string) =>
  wordPaths(word).some((path) => heightAbove(path, cwd) !== undefined);
