import { hostGitBytes } from '../safe-git.ts';

/**
 * Authority checks stay local and bounded; callers turn any failure into a refusal. They also
 * read a change's own checkout (its status), so they run none of its hooks (safe-git.ts).
 */
export const authorityGitBytes = (root: string, args: string[]): Buffer =>
  hostGitBytes(root, args, { timeout: 2_000, env: { GIT_NO_LAZY_FETCH: '1' } });

export const authorityGit = (root: string, args: string[]): string =>
  authorityGitBytes(root, args).toString('utf8');
