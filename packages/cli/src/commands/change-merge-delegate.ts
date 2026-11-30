import { z } from 'zod';
import type { Check } from './change.ts';
import { context, dirty, hasMerge, type MergeResult, type MergeTools } from './change-merge.ts';
import { type CurrentMemo, currentMerge } from './change-merge-current.ts';
import { mainDirtyRefusal, publicationDirtyMain } from './change-merge-main.ts';
import { mainCommit } from './main-ref.ts';
import { immutableFacts, type MergeFacts, mergeRefusal } from './ui/merge-authority.ts';
import { observedGit } from './ui/merge-observed.ts';

export type MainPublicationCheck = (report: boolean) => MergeResult | undefined;
export type FinalMerge = (
  facts: MergeFacts,
  current: () => boolean,
  checkMain: MainPublicationCheck,
) => Promise<MergeResult>;
type Measurement = MergeFacts['checks'][number];
const checkSchema = z.object({
  command: z.string().min(1),
  ok: z.boolean(),
  exitCode: z.number().int().nullable(),
  afterMerge: z.literal(true).optional(),
});

/** Boolean-only callers remain supported locally; a host only receives actual measurements. */
export function measuredTools(tools: MergeTools, checks: Measurement[]): MergeTools {
  return {
    ...tools,
    check: async (cwd, change, report, measurements, failed) => {
      const head = await observedGit(cwd, ['rev-parse', 'HEAD']);
      let results: Check[] | undefined;
      const ok = await tools.check(
        cwd,
        change,
        report,
        (found) => {
          results = z.array(checkSchema).parse(found);
          measurements?.(results);
        },
        failed,
      );
      if (!ok || !results || results.some((c) => !c.afterMerge && (!c.ok || c.exitCode !== 0)))
        return false;
      checks.push({ head, results });
      return true;
    },
  };
}

/** Same final checks as promotion, without issuing a write for the automatic guard to intercept. */
export async function delegateMerge(
  root: string,
  change: string,
  path: string,
  refs: { old: string; tip: string; main?: string },
  candidate: string,
  tools: MergeTools,
  checks: Measurement[],
): Promise<MergeResult> {
  const git = observedGit;
  const { tree, main, offset } = await context(root, change, git);
  if (main?.path !== refs.main || (main && (await hasMerge(main.path, git))))
    return mergeRefusal('merge_artifact_changed');
  if (await dirty(tree.path, git, offset)) return mergeRefusal('merge_artifact_changed');
  const dirtyMain = await mainDirtyRefusal(main?.path, offset, refs.tip, { ...tools, git });
  if (dirtyMain) return tools.onDirtyMain ? dirtyMain : mergeRefusal('merge_artifact_changed');
  if (
    refs.tip !== (await git(root, ['rev-parse', `refs/heads/${tree.branch}`])) ||
    refs.tip !== (await git(tree.path, ['rev-parse', 'HEAD'])) ||
    refs.old !== (await mainCommit(root, git)) ||
    candidate !== (await git(path, ['rev-parse', 'HEAD'])) ||
    (await dirty(path, git))
  )
    return mergeRefusal('merge_artifact_changed');
  if (checks.length !== 2 || checks[0]?.head !== refs.tip || checks[1]?.head !== candidate)
    return mergeRefusal('merge_artifact_changed');
  if (tools.approval && (!(await tools.approval.refresh()) || !tools.approval.current()))
    return mergeRefusal('merge_artifact_changed');
  await tools.beforeDelegate?.(path, [refs.old, candidate]);
  if (tools.approval && !tools.approval.current()) return mergeRefusal('merge_artifact_changed');
  // The final check runs several times around the host call; Git's status is read every time, the
  // real paths behind an unchanged one once.
  const memo: CurrentMemo = new Map();
  return (tools.delegate as FinalMerge)(
    immutableFacts({
      change,
      head: refs.tip,
      base: refs.old,
      candidate,
      checks,
    }),
    () => currentMerge(root, tree, path, refs, candidate, tools.approval, memo),
    (report) =>
      publicationDirtyMain(
        root,
        refs.main,
        offset,
        refs.tip,
        report ? tools.onDirtyMain : undefined,
      ),
  );
}
