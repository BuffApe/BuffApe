import { gitFeatures } from '../commands/git-safety.ts';
import { hostGitArgs, hostGitEnv } from '../commands/safe-git.ts';
import { findGitSync } from '../commands/ui/chat/turn-check-run.ts';

/**
 * git-safety.ts asks each git once per process what it supports (`git version`, `git
 * --no-lazy-fetch version`) and reads the person's carried settings (`git config`) when it first
 * builds a call. This runs those first-use probes now, for `git` and for the checks' git by its
 * full path (turn-check-run.ts), against whatever `spawnSync` is at the time (the real one), so a
 * test that counts or mocks synchronous calls afterwards sees only its own.
 */
export function warmGitSafety(): void {
  hostGitArgs([]);
  hostGitEnv();
  gitFeatures(findGitSync([]));
}
