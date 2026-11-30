import { join } from 'node:path';
import type { StudioState, Viewer } from '@buffcore/contracts/workbench';
import { vi } from 'vitest';
import { defaultMergeTools, type MergeTools } from '../commands/change-merge.ts';
import type { HostMerge, HostMergeInput } from '../commands/ui/merge-authority.ts';
import type { UiRequest } from '../commands/ui/routes.ts';
import { commit, git, product, put } from './autopilot-fixture.ts';
import { diagnosticRun } from './snapshot-diagnostics.ts';

export const mergeViewer: Viewer = {
  name: 'Verified sender',
  email: 'sender@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
};
export function mergeFixture(file = 'feature.txt', prototype = false) {
  const root = product();
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [node test]\n---\nNotes.\n',
  );
  if (prototype) put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  commit(root);
  const base = git(root, 'rev-parse', 'HEAD');
  const tree = join(root, '.ape/change');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, file, 'changed\n');
  const head = commit(tree);
  const check = vi.fn<MergeTools['check']>(async (_cwd, _change, report, measurements) => {
    report?.(diagnosticRun({ state: 'passed' }));
    measurements?.([
      { command: 'node test', ok: true, exitCode: 0, output: 'do not send this output' },
      { command: 'ape prototype snapshot', ok: false, exitCode: null, afterMerge: true },
    ]);
    return true;
  });
  const studioGit = vi.fn(defaultMergeTools.git);
  const tools: MergeTools = { git: studioGit, check };
  const person = (merge?: HostMerge) => ({
    identity: { viewer: mergeViewer },
    hosted: true,
    ...(merge ? { merge } : {}),
  });
  return { root, tree, base, head, tools, check, studioGit, person };
}
/** The fixture host has its own executor. It neither enters mergeOne nor uses studio tools. */
export function fixtureHost(root: string): HostMerge {
  return (input: HostMergeInput) =>
    input.publish(() => {
      git(root, 'reset', '--hard', input.candidate);
      return { status: 'merged', head: input.head, receipt: '<b>queue receipt</b>' };
    });
}
export const emptyStudio = (): StudioState => ({
  product: { name: 'Fixture', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  seeds: [],
  runs: {},
  work: { worktrees: [], clashes: [], merging: null },
});
/** A state read by a signed-in viewer; `readOnly` has no build right. */
export const studioRead = (readOnly = false): Pick<UiRequest, 'identity'> => ({
  identity: { viewer: readOnly ? { ...mergeViewer, rights: [] } : mergeViewer },
});
