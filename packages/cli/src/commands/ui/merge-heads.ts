import { observedGit } from './merge-observed.ts';

/** Each change's branch head, from one read; a change with several branches is unknown. */
export async function branchHeads(root: string): Promise<Map<string, string | null>> {
  const heads = new Map<string, string | null>();
  const lines = await observedGit(root, [
    'for-each-ref',
    '--format=%(objectname) %(refname)',
    'refs/heads/change/',
  ]);
  for (const line of lines.split('\n').filter(Boolean)) {
    const [head, ref] = line.split(' ') as [string, string];
    const id = /^refs\/heads\/change\/(C-\d{3,})-/.exec(ref)?.[1];
    if (id) heads.set(id, heads.has(id) ? null : head);
  }
  return heads;
}
