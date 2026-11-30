import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mainCommitSync } from '../commands/main-ref.ts';
import { inferModel } from '../commands/prototype/data-model.ts';
import { approveVersion } from '../commands/prototype/versions.ts';
import { product, put } from './change-environment-fixture.ts';

export const own = 'C-001';
export const other = 'C-097';
export const sample = 'prototype/data/notes.ts';
export const notes = [{ id: 'n1', title: 'Groceries', old: true }];
export const addedField = { change: 'added', record: 'notes', field: 'pinned' };
export const addedRecord = { change: 'added', record: 'tags' };

export const git = (cwd: string, args: string[], input?: string) =>
  execFileSync('git', ['--no-optional-locks', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
    input,
  }).trim();

export function save(root: string, message: string) {
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-F', '-'], message);
  return git(root, ['rev-parse', 'HEAD']);
}

export const mainTip = (root: string) => mainCommitSync((args) => git(root, args));
export const catchUp = (tree: string) => git(tree, ['merge', '-q', '--no-edit', mainTip(tree)]);

export interface FixtureOptions {
  /** Take the approval on the change's branch instead of on main. */
  onBranch?: boolean;
  /** Leave blank lines after the records so two edits can merge without conflict. */
  padded?: boolean;
}

export const padding = '\n\n\n\n// end of samples\n';

export function dataFixture(
  subfolder = '',
  priorRow?: Record<string, unknown>,
  { onBranch = false, padded = false }: FixtureOptions = {},
) {
  const { root: repo, tree: worktree } = product();
  const root = join(repo, subfolder);
  const tree = join(worktree, subfolder);
  const body = (rows: unknown) =>
    `export const notes = ${JSON.stringify(rows)};\n${padded ? padding : ''}`;
  if (priorRow) {
    put(root, sample, body([priorRow]));
    const old = save(repo, 'Samples before approval');
    git(repo, ['branch', 'restore-samples', old]);
    if (onBranch) catchUp(worktree);
  }
  // The approval is committed where it is taken: on main, or on the branch.
  const at = onBranch ? worktree : repo;
  const dir = onBranch ? tree : root;
  put(dir, sample, body(notes));
  put(dir, 'prototype/data/tags.ts', 'export const tags = [];\n');
  put(dir, `plan/changes/${other}-tags.md`, changePlan(other, 'Tags', 'node -v'));
  const commit = save(at, 'Approved samples');
  const folder = `prototype/snapshots/${commit}`;
  const report = JSON.stringify({ commit, dirty: false });
  const data = JSON.stringify(inferModel({ [sample]: { notes } }));
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  put(dir, `${folder}/report.json`, report);
  put(dir, `${folder}/data.json`, data);
  put(
    dir,
    `prototype/versions/${own}.json`,
    JSON.stringify({
      change: own,
      versions: [
        {
          version: 1,
          commit,
          report: hash(report),
          data: hash(data),
          design: '',
          why: 'Approved sample records',
          at: new Date().toISOString(),
        },
      ],
    }),
  );
  save(at, 'Snapshot and version');
  approveVersion(dir, own, 1, 'fixture@example.test', new Date());
  save(at, 'Approve version');
  if (!onBranch) catchUp(worktree);
  return { root, tree, repo, worktree, commit };
}

export function changePlan(id: string, title: string, check: string) {
  return [
    '---',
    `id: ${id}`,
    `title: ${title}`,
    'type: feature',
    'milestone: First',
    'touches: {}',
    `doneWhen: [${JSON.stringify(check)}]`,
    '---',
    title,
    '',
  ].join('\n');
}

export function addSamples(
  root: string,
  row: Record<string, unknown> = { ...notes[0], pinned: true },
) {
  put(root, sample, `export const notes = ${JSON.stringify([row])};\n`);
  put(root, 'prototype/data/tags.ts', 'export const tags = [{ id: "t1" }];\n');
}
