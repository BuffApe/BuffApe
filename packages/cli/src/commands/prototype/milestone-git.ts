import { hostGitBytes } from '../safe-git.ts';
import { readBlobs } from './milestone-blobs.ts';

/** Every authority read is local, bounded and immune to replacement objects. */
export const milestoneGit = (
  root: string,
  args: string[],
  input?: string,
  maxBuffer = 4 * 1024 * 1024,
): Buffer =>
  hostGitBytes(root, ['--no-replace-objects', ...args], {
    input,
    timeout: 2_000,
    maxBuffer,
    env: { GIT_NO_LAZY_FETCH: '1' },
  });
export const milestoneGitText = (root: string, args: string[]) =>
  milestoneGit(root, args).toString('utf8').trim();

export function requireSource(root: string, commit: string, head: string): void {
  if (
    !/^[a-f0-9]{40}$/.test(commit) ||
    milestoneGitText(root, ['cat-file', '-t', commit]) !== 'commit'
  )
    throw new Error('Not a source commit');
  milestoneGit(root, ['merge-base', '--is-ancestor', commit, head]);
}

export function committedPlan(root: string, ref: string) {
  const tree = milestoneGit(root, [
    'ls-tree',
    '-r',
    '-z',
    ref,
    '--',
    'plan/roadmap.md',
    'plan/changes/',
    'prototype/versions/',
  ]);
  const files = new Map<string, string>();
  for (const entry of tree.toString('utf8').split('\0').filter(Boolean)) {
    const match = /^\d+ blob ([a-f0-9]{40})\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error('Unreadable plan tree');
    files.set(match[2] as string, match[1] as string);
  }
  const contents = new Map<string, string>();
  return {
    preload: () => {
      const ids = [
        ...new Set([...files].filter(([path]) => path.startsWith('plan/')).map(([, id]) => id)),
      ];
      for (const [id, text] of readBlobs(root, ids)) {
        if (text === null) throw new Error('Missing plan blob');
        contents.set(id, text);
      }
    },
    read: (path: string): string => {
      const id = files.get(path);
      if (!id) throw new Error('Missing plan file');
      if (!contents.has(id))
        contents.set(
          id,
          milestoneGit(root, ['show', `${ref}:./${path}`])
            .toString('utf8')
            .replace(/\r\n/g, '\n'),
        );
      return contents.get(id) as string;
    },
    files: (path: string) => [...files.keys()].filter((file) => file.startsWith(`${path}/`)),
  };
}
