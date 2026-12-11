/**
 * A turn's end, once its process has closed (turn.ts): an ACP turn's check, a retry or another
 * agent taking over, the prototype scenes it changed, the change's save, Autopilot's next step,
 * then the end recorded.
 */
import { finishAutopilot } from '../autopilot.ts';
import type { AcpTurns } from './acp-input.ts';
import { finishChangeSave, type UnsavedTurn } from './change-save-turn.ts';
import type { HeldMerges } from './held-merges.ts';
import * as orphans from './orphans.ts';
import { t } from './prompt.ts';
import { recordTurnEnd } from './recorded-turn.ts';
import { retryStart } from './retry-start.ts';
import { type ChatStore, message } from './store.ts';
import type { TurnResult } from './stream.ts';
import { mayChangeScenes, turnScenes } from './turn-scenes.ts';
import type { Active } from './turn-state.ts';
import { noteFailure } from './unsent.ts';
import { writesInChange } from './worktree.ts';

/** The engine's side of a turn's end. */
export interface TurnEnding {
  root: string;
  store: ChatStore;
  heldMerges: HeldMerges;
  /** The tip each tree's last automatic save tried, by tree. */
  attemptedTips: Map<string, string>;
  acp: Pick<AcpTurns, 'settle'>;
  relaunch: (run: Active) => Promise<void>;
  /** Another agent takes over a signed-out turn: false when none can. */
  takeover: (run: Active) => Promise<boolean>;
  finish: (run: Active, failed: boolean, unsaved?: UnsavedTurn) => void;
}

/** Ends `run` with its process's `result`. */
export async function endTurn(engine: TurnEnding, run: Active, result: TurnResult): Promise<void> {
  const { root, store, attemptedTips } = engine;
  try {
    orphans.clearTurnProcess(store, run.chat.id);
  } finally {
    if (run.acp) result = await engine.acp.settle(run, result); // the check, whatever came first
  }
  const failed = result.code !== 0 || result.failed || !result.done;
  if (failed && !result.idle && !run.stopped && retryStart(run)) return engine.relaunch(run);
  if (failed && !run.stopped && result.resume === 'fresh' && !run.retryNotice && run.accepted) {
    run.retryNotice = message(run.chat, 'system', t('chat.resumeRestarted'));
    await engine.relaunch(run);
    return;
  }
  if (failed && !result.idle && !run.stopped) {
    noteFailure(run, result);
    if (result.signedOut && (await engine.takeover(run))) return;
  }
  const first = run.firstMessage ?? 0;
  if (!failed && !run.stopped && mayChangeScenes(run.chat, first))
    run.scenes = await turnScenes(run.tree, run.chat, first);
  const saved = writesInChange(run.chat)
    ? await finishChangeSave(root, run, failed, attemptedTips.get(run.tree))
    : undefined;
  const unsaved = saved?.unsaved;
  if (!unsaved && !failed && !run.stopped && !run.person?.merge && writesInChange(run.chat))
    recordTurnEnd(run, false);
  const automatic =
    !saved?.quiet && !unsaved && !failed && !run.stopped
      ? finishAutopilot(
          root,
          run,
          store,
          engine.heldMerges.pause(run, () => attemptedTips.delete(run.tree)),
        )
      : undefined;
  if (automatic) {
    if (saved?.commit) attemptedTips.set(run.tree, saved.commit);
    await automatic;
  }
  if (!failed && !run.stopped && result.session) run.chat.session = result.session;
  engine.finish(run, failed, unsaved);
}
