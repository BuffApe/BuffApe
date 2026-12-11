import { execFile } from 'node:child_process';
import type { Viewer } from '@buffcore/contracts/workbench';
import { checkHeld } from '../git-safety.ts';
import { gitBinary, hostGitArgs, hostGitEnv } from '../safe-git.ts';
import { stopTree } from './runner.ts';
export type Git = (
  args: string[],
  index?: string,
  input?: string,
  maxBuffer?: number,
) => Promise<string>;

export function gitFor(
  root: string,
  viewer?: Pick<Viewer, 'name' | 'email'>,
  automatic = false,
): Git {
  return (args, index, input, maxBuffer = 4 * 1024 * 1024) =>
    new Promise((resolve, reject) => {
      checkHeld(root); // not while an agent's turn has git's settings changed (git-hold.ts)
      if (automatic && args[0] === 'diff' && args.includes('--name-only'))
        args = [...args, '--relative'];
      const literal =
        ['add', 'rm', 'reset'].includes(args[0] ?? '') ||
        (args[0] === 'ls-files' && args.includes('--'));
      // Only the Save's own hook steps (git's hook run and its main update-ref) run the product's
      // hooks, once save-hooks.ts found their folder unchanged. A config read sees the person's own
      // settings (signing, hooksPath), with none of ape's overrides.
      const hooks = args[0] === 'hook' || args[0] === 'update-ref';
      const own = literal ? ['--literal-pathspecs', ...args] : args;
      const child = execFile(
        gitBinary(),
        args[0] === 'config' ? own : hostGitArgs(own, hooks),
        {
          cwd: root,
          windowsHide: true,
          maxBuffer,
          env: gitEnvironment(args, index, viewer),
        },
        (error, stdout, stderr) => {
          clearTimeout(timer);
          if (error) reject(Object.assign(error, { stdout, stderr }));
          else resolve(stdout);
        },
      );
      // A product's commit hooks may run its checks; anything else is quick.
      const limit = args[0] === 'hook' ? 600_000 : 120_000;
      const timer = setTimeout(() => {
        stopTree(child);
        reject(Object.assign(new Error('Git timed out'), { code: 'ETIMEDOUT' }));
      }, limit);
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
    });
}

function gitEnvironment(
  args: string[],
  index?: string,
  viewer?: Pick<Viewer, 'name' | 'email'>,
): NodeJS.ProcessEnv {
  return hostGitEnv({
    // Hooks get the environment `git commit -m` gives them: no editor, plain pathspecs.
    ...(args[0] === 'hook' ? { GIT_EDITOR: ':' } : {}),
    ...(index ? { GIT_INDEX_FILE: index } : {}),
    ...(viewer ? identityEnv(viewer) : {}),
  });
}

/** A person's name (and email) on both Git roles of a commit. */
export function identityEnv(viewer: Pick<Viewer, 'name' | 'email'>): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: viewer.name,
    GIT_COMMITTER_NAME: viewer.name,
    ...(viewer.email ? { GIT_AUTHOR_EMAIL: viewer.email, GIT_COMMITTER_EMAIL: viewer.email } : {}),
  };
}

/** The person's local name, overriding inherited agent identities on both Git roles. */
export async function approvalIdentity(root: string, by?: string, viewerName?: string) {
  const local = gitFor(root);
  const email = (await local(['config', 'user.email']).catch(() => '')).trim();
  const signer = by ?? email;
  const name =
    viewerName ??
    (signer === email
      ? (await local(['config', 'user.name']).catch(() => signer)).trim() || signer
      : signer);
  return { name, email: signer };
}

export async function approvalGit(root: string, by?: string, viewerName?: string): Promise<Git> {
  return gitFor(root, await approvalIdentity(root, by, viewerName));
}
