export const MAIN_REF = 'refs/heads/main';

export function mainCheckoutIn(list: string): string | undefined {
  const fields = list
    .split('\0\0')
    .map((record) => record.split('\0'))
    .find((record) => record.includes(`branch ${MAIN_REF}`));
  return fields?.find((field) => field.startsWith('worktree '))?.slice(9);
}

// Resolve the exact ref before peeling it. A revision expression can also match a nested ref.
const mainRefArgs = () => ['show-ref', '--verify', '--hash', MAIN_REF];
const peel = (oid: string) => ['rev-parse', '--verify', `${oid.trim()}^{commit}`];

export async function mainCommit(
  root: string,
  git: (cwd: string, args: string[]) => Promise<string>,
) {
  const oid = await git(root, mainRefArgs());
  return (await git(root, peel(oid))).trim();
}

export function mainCommitSync(git: (args: string[]) => string) {
  return git(peel(git(mainRefArgs()))).trim();
}
