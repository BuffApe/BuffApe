import type { Chat } from '@buffcore/contracts/workbench';
import { effectiveLevel } from '../../agents-file.ts';
import { automaticChangeSave } from '../autopilot-loop.ts';
import { changeSavePaths } from '../save-change.ts';
import { isAcpAgent } from './defs.ts';
import type { Active } from './turn-state.ts';
import { writesInChange } from './worktree.ts';

export type UnsavedTurn = NonNullable<Chat['messages'][number]['end']>['unsaved'];

export async function readUnsavedTurn(root: string, run: Active): Promise<UnsavedTurn> {
  if (!writesInChange(run.chat) || !run.launched) return;
  try {
    const { paths } = await changeSavePaths(root, run.chat.change);
    return paths.length ? { count: paths.length } : undefined;
  } catch {
    return {};
  }
}

/** The writer still owns the checkout until its save or file count has settled. */
export async function finishChangeSave(
  root: string,
  run: Active,
  failed: boolean,
  attemptedTip?: string,
): Promise<{ unsaved?: UnsavedTurn; quiet?: boolean; commit?: string } | undefined> {
  if (!writesInChange(run.chat) || !run.launched) return;
  const allowed = () =>
    !run.stopped && !run.install?.signal.aborted && effectiveLevel(root) === 'auto';
  // Only Claude Code's, Codex's and OpenCode's turns are saved automatically.
  if (!failed && !isAcpAgent(run.chat.agent) && allowed()) {
    const result = await automaticChangeSave(
      root,
      run.chat.change,
      run.chat,
      run.person,
      allowed,
      run.install?.signal,
    ).catch(() => undefined);
    if (result?.ok) {
      const quiet =
        ('integrated' in result && result.integrated === true) ||
        ('tip' in result && !!result.tip && result.tip === attemptedTip);
      const commit =
        'commit' in result && typeof result.commit === 'string' ? result.commit : undefined;
      return { quiet, commit };
    }
    if (result && 'count' in result)
      return { unsaved: typeof result.count === 'number' ? { count: result.count } : {} };
  }
  return { unsaved: await readUnsavedTurn(root, run) };
}
