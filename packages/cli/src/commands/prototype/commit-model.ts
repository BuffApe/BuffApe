// A commit's data model (`data.json`) or design system (`design.json`): the file its newest
// snapshot committed beside `report.json` (`prototype/snapshots/<folder>/`), read from git, so no
// checkout or database is needed.
import type { DataModel } from './data-model.ts';
import { type GitRead, git } from './report.ts';
import { parseReport } from './snapshot-trust.ts';

export interface CommitFile<T> {
  /** The commit asked for, as its short hash. */
  commit: string;
  /** The snapshot the file is from: its folder under `prototype/snapshots/`. */
  snapshot: string;
  json: T;
}

/** A file in `commit`, from the product's root (which may be a folder inside the repository). */
const show = (root: string, commit: string, path: string, read?: GitRead) =>
  git(root, ['show', `${commit}:./${path}`], read);

/**
 * `name` (e.g. `data.json`) from the snapshots `commit` (a hash, a branch or a tag) holds: the
 * newest by its report's `createdAt` that stored one. Refused, saying `missing`, when there is no
 * such commit or no snapshot of it stored the file.
 */
export function commitSnapshotFile<T>(
  root: string,
  commit: string,
  name: string,
  missing: string,
  read?: GitRead,
): CommitFile<T> {
  let short: string;
  try {
    short = git(root, ['rev-parse', '--short', '--verify', `${commit}^{commit}`], read);
  } catch (cause) {
    throw new Error(`There is no commit "${commit}" in this repository.`, { cause });
  }
  const files = git(
    root,
    ['ls-tree', '-r', '--name-only', short, '--', 'prototype/snapshots/'],
    read,
  )
    .split('\n')
    .filter(Boolean);
  const folders = files
    .filter((f) => f.endsWith(`/${name}`))
    .map((f) => f.split('/').at(-2) as string)
    .filter((folder) => files.includes(`prototype/snapshots/${folder}/report.json`));
  const newest = folders
    .map((folder) => {
      const report = parseReport(
        show(root, short, `prototype/snapshots/${folder}/report.json`, read),
      );
      return { folder, createdAt: String(report.createdAt ?? '') };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest) throw new Error(`Commit ${short} holds no snapshot with ${missing}.`);
  const json = JSON.parse(show(root, short, `prototype/snapshots/${newest.folder}/${name}`, read));
  return { commit: short, snapshot: newest.folder, json };
}

export interface CommitModel {
  commit: string;
  snapshot: string;
  model: DataModel;
}

/** The data model of `commit`: the `data.json` of its newest snapshot that stored one. */
export function commitModel(root: string, commit: string): CommitModel {
  const { json, ...from } = commitSnapshotFile<DataModel>(
    root,
    commit,
    'data.json',
    'a data model: run ape prototype snapshot and commit its report.json and data.json',
  );
  return { ...from, model: json };
}
