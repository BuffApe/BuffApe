import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type {
  MilestonePrototypeVersion,
  MilestonePrototypeVersions,
} from '@buffcore/contracts/approvals';

const roots: string[] = [];
export const at = '2026-11-03T12:00:00.000Z';
export const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
export const blob = (root: string, text: string) =>
  execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: root,
    input: text,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
export function put(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
export function commit(root: string) {
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
}
export const brief = (id = 'C-001', milestone = 'M-001', words = 'Notes.') =>
  `---\nid: ${id}\ntitle: Notes\nmilestone: ${JSON.stringify(milestone)}\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\n${words}\n`;
export const change = (root: string, id = 'C-001', milestone = 'M-001', words = 'Notes.') =>
  put(root, `plan/changes/${id}-notes.md`, brief(id, milestone, words));
export function roadmap(root: string, ids = ['C-001'], key = 'M-001') {
  put(
    root,
    'plan/roadmap.md',
    `# Roadmap\n\n## ${key}: First\n${ids.map((id) => `- ${id}: Notes`).join('\n')}\n`,
  );
}
export function version(
  source: string,
  covers = ['C-001'],
  number = 1,
  approved = true,
): MilestonePrototypeVersion {
  return {
    version: number,
    commit: source,
    report: 'r',
    data: 'd',
    design: 's',
    why: 'First journey',
    at,
    covers,
    ...(approved
      ? {
          approval: {
            kind: 'prototype' as const,
            signatures: [
              {
                by: 'person@example.test',
                at,
                commit: source,
                fingerprint: 'r:d:s',
              },
            ],
          },
        }
      : {}),
  };
}
export function save(root: string, versions: MilestonePrototypeVersion[], milestone = 'M-001') {
  const record: MilestonePrototypeVersions = { milestone, versions };
  put(root, `prototype/versions/milestones/${milestone}.json`, JSON.stringify(record));
  return record;
}
export function fixture(ids = ['C-001'], subfolder = '') {
  const repo = mkdtempSync(join(tmpdir(), 'ape-ap11-'));
  roots.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 'Fixture');
  git(repo, 'config', 'user.email', 'person@example.test');
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'config', 'commit.gpgsign', 'false');
  const root = join(repo, subfolder);
  for (const id of ids) change(root, id);
  roadmap(root, ids);
  const source = commit(repo);
  save(root, [version(source, ids)]);
  return { root, source, repo };
}
export function cleanup() {
  for (const root of roots.splice(0)) {
    if (
      !resolve(root).startsWith(
        `${resolve(tmpdir())}${process.platform === 'win32' ? '\\' : '/'}ape-ap11-`,
      )
    )
      throw new Error('Outside fixture directory');
    rmSync(root, { recursive: true, force: true });
  }
}
