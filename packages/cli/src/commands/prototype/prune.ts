// `ape prototype prune`: committed snapshot folders under `prototype/snapshots/` that no version
// names are dead weight (about 2 MB of data each), and git keeps them in history. Prune removes
// them from the working tree; the person commits the deletion. It keeps every folder a record in
// `prototype/versions/` (or `design/approval.json`) names by its source commit or its report's
// fingerprint, the newest committed snapshot, HEAD's, any folder with unsaved changes, and `comp/`.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pruneText } from './prune-words.ts';
import { git, gitBytes, snapshotsDir } from './report.ts';

/** Why a committed folder stays. */
export type KeptBecause = 'version' | 'newest' | 'head' | 'unsaved';

export interface PruneResult {
  ok: true;
  dryRun: boolean;
  /** The folders removed (with `--dry-run`, the ones that would be), under `prototype/snapshots/`. */
  removed: string[];
  kept: { folder: string; because: KeptBecause }[];
}

const SNAPSHOTS = 'prototype/snapshots/';
const HASH = /^[0-9a-f]{7,40}$/;

/** The commit-named folders git tracks under `prototype/snapshots/` (never `comp/`). */
function committedFolders(root: string): string[] {
  const listed = gitBytes(root, ['ls-files', '-z', '--', SNAPSHOTS]).toString('utf8');
  const folders = new Set<string>();
  for (const path of listed.split('\0')) {
    const [folder, file] = path.slice(SNAPSHOTS.length).split('/');
    if (path.startsWith(SNAPSHOTS) && folder && file && HASH.test(folder)) folders.add(folder);
  }
  return [...folders].sort();
}

/** Every `commit` and `report` string anywhere in a record. */
function collect(value: unknown, into: { commits: Set<string>; reports: Set<string> }): void {
  if (Array.isArray(value)) for (const item of value) collect(item, into);
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      if (key === 'commit' && typeof item === 'string') into.commits.add(item.toLowerCase());
      else if (key === 'report' && typeof item === 'string') into.reports.add(item);
      else collect(item, into);
    }
}

/** The JSON files under a folder, at any depth. */
function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return jsonFiles(path);
    return entry.name.endsWith('.json') ? [path] : [];
  });
}

/** What the records name: source commits and report fingerprints. A record that won't parse refuses. */
function references(root: string) {
  const into = { commits: new Set<string>(), reports: new Set<string>() };
  const files = jsonFiles(join(root, 'prototype', 'versions'));
  const approval = join(root, 'design', 'approval.json');
  if (existsSync(approval)) files.push(approval);
  for (const file of files) {
    try {
      collect(JSON.parse(readFileSync(file, 'utf8')), into);
    } catch (cause) {
      throw new Error(pruneText('prune.unreadable', { file }), { cause });
    }
  }
  return into;
}

const readReport = (root: string, folder: string): Buffer | undefined => {
  try {
    return readFileSync(join(snapshotsDir(root), folder, 'report.json'));
  } catch {
    return undefined;
  }
};

const createdAt = (bytes: Buffer | undefined): string => {
  try {
    const at = (JSON.parse(bytes?.toString('utf8') ?? '') as { createdAt?: unknown }).createdAt;
    return typeof at === 'string' ? at : '';
  } catch {
    return '';
  }
};

/** The folders under `prototype/snapshots/` with unsaved changes, as `git status` lists them. */
function unsavedFolders(root: string): Set<string> {
  const status = gitBytes(root, [
    'status',
    '--porcelain=v1',
    '-z',
    '--no-renames',
    '--',
    SNAPSHOTS,
  ]);
  const prefix = `${git(root, ['rev-parse', '--show-prefix'])}${SNAPSHOTS}`;
  const folders = new Set<string>();
  for (const entry of status.toString('utf8').split('\0')) {
    const path = entry.slice(3);
    if (path.startsWith(prefix)) folders.add(path.slice(prefix.length).split('/')[0] ?? '');
  }
  return folders;
}

/** Remove (or, with `dryRun`, list) the committed snapshot folders nothing needs. */
export function pruneSnapshots(root: string, { dryRun = false } = {}): PruneResult {
  const folders = committedFolders(root);
  const { commits, reports } = references(root);
  const head = git(root, ['rev-parse', 'HEAD']).toLowerCase();
  const unsaved = unsavedFolders(root);
  const bytes = new Map(folders.map((folder) => [folder, readReport(root, folder)]));
  const newest = [...folders].sort((a, b) =>
    createdAt(bytes.get(b)).localeCompare(createdAt(bytes.get(a))),
  )[0];
  const named = (folder: string) => {
    const report = bytes.get(folder);
    const digest = report && createHash('sha256').update(report).digest('hex');
    return (
      (digest !== undefined && reports.has(digest)) ||
      [...commits].some((commit) => commit.startsWith(folder) || folder.startsWith(commit))
    );
  };
  const because = (folder: string): KeptBecause | undefined => {
    if (named(folder)) return 'version';
    if (head.startsWith(folder)) return 'head';
    if (unsaved.has(folder)) return 'unsaved';
    if (folder === newest) return 'newest';
    return undefined;
  };
  const result: PruneResult = { ok: true, dryRun, removed: [], kept: [] };
  for (const folder of folders) {
    const kept = because(folder);
    if (kept) result.kept.push({ folder, because: kept });
    else result.removed.push(folder);
  }
  if (!dryRun)
    for (const folder of result.removed)
      rmSync(join(snapshotsDir(root), folder), { recursive: true, force: true });
  return result;
}
