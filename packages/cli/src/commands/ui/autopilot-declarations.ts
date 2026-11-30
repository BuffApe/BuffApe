import { fourAtATime, gateChange, readTree, type TreeRow, treeVerdict } from '../change-screens.ts';
import { AutoAsk, autoT } from './autopilot-person.ts';

/** The changes whose waiver the save would grant or take away, main's tree against the saved one. */
async function flipped(root: string, base: string, tree: string, changes: readonly string[]) {
  const [before, after] = await Promise.all([readTree(root, base), readTree(root, tree)]);
  const flips = await fourAtATime(changes, async (change) => {
    const waived = async (rows: TreeRow[]) => (await treeVerdict(root, change, rows)) === 'waived';
    return (await waived(before)) !== (await waived(after));
  });
  return changes.filter((_, at) => flips[at]);
}

/**
 * Whether a change needs its prototype (`noScreens`, change-screens.ts) is a person's decision, so
 * an automatic save that changes it waits for a person's own save. The gate's own reader reads main
 * (`base`) and the exact tree the save would commit; a failed read holds the save too.
 */
export async function autoDeclarations(
  root: string,
  base: string,
  tree: string,
  files: readonly string[],
): Promise<void> {
  const changes = [...new Set(files.flatMap((file) => gateChange(file) ?? []))];
  if (!changes.length) return;
  const held = await flipped(root, base, tree, changes).catch(() => changes);
  const named = files.filter((file) => held.includes(gateChange(file) ?? ''));
  if (named.length) throw new AutoAsk(autoT('auto.screens', { files: named.join(', ') }));
}
