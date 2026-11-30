import { requireReusedScenes } from '../prototype/snapshot-reuse.ts';
import { pickVersion, versionSnapshot } from '../prototype/versions.ts';
import type { ApprovalArtifact } from './approval-authority.ts';
import { authorityGit, authorityGitBytes } from './authority-git.ts';
import { authorityVersion } from './studio-versions.ts';

const git = (root: string, args: string[]) => authorityGit(root, args).trim();

export function verifiedHead(root: string): string {
  const head = git(root, ['rev-parse', '--verify', 'HEAD^{commit}']);
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error();
  return head;
}

export function prototypeArtifact(
  root: string,
  change: string,
  wanted: number,
  latest = false,
  signing = false,
): ApprovalArtifact {
  const version = pickVersion(authorityVersion(root, change), wanted);
  const source = git(root, [
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${version.commit}^{commit}`,
  ]);
  if (source !== version.commit) throw new Error();
  const saved = versionSnapshot(root, source, version, authorityGitBytes);
  const current = latest
    ? versionSnapshot(root, verifiedHead(root), undefined, authorityGitBytes)
    : saved;
  if (
    saved.report.scene !== undefined ||
    current.report.scene !== undefined ||
    git(root, ['status', '--porcelain', '--', 'prototype/snapshots/']) ||
    saved.fingerprints.report !== version.report ||
    Object.entries(current.fingerprints).some(
      ([key, hash]) => version[key as 'report' | 'data' | 'design'] !== hash,
    )
  )
    throw new Error();
  requireReusedScenes(root, saved.report, signing);
  return {
    kind: 'prototype',
    version: { change, version: version.version },
    commit: source,
    fingerprint: `${version.report}:${version.data}:${version.design}`,
  };
}
