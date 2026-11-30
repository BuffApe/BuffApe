export async function shallowHistory(git: (args: string[]) => Promise<string>): Promise<boolean> {
  return (await git(['rev-parse', '--is-shallow-repository'])).trim() !== 'false';
}

/** Only tips brought into main through a merge count as completed changes. Git failures propagate. */
export async function mergedBranches(
  main: string,
  git: (args: string[]) => Promise<string>,
): Promise<Map<string, string>> {
  if (await shallowHistory(git)) return new Map();
  const contained = await git([
    'for-each-ref',
    `--merged=${main}`,
    '--format=%(refname:short) %(objectname)',
    'refs/heads/',
  ]);
  const firstParent = new Set(
    (await git(['rev-list', '--first-parent', main])).trim().split(/\r?\n/),
  );
  return new Map(
    contained
      .trim()
      .split(/\r?\n/)
      .flatMap((line) => {
        const [branch, tip] = line.split(' ');
        return branch && tip && !firstParent.has(tip) ? [[branch, tip]] : [];
      }),
  );
}
