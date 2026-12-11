import type { AutoChoice } from '@buffcore/contracts/workbench';
import { effectiveLevel } from '../agents-file.ts';
import { automaticLoop } from './autopilot-loop.ts';
import {
  type MainDirtyCheckout,
  mainDirtyWaitMs,
  type ObserveDirtyMain,
} from './autopilot-main-dirty.ts';
import { automaticMerge } from './autopilot-merge.ts';
import { AutoAsk, autoPerson, autoT } from './autopilot-person.ts';
import { readAutoChoices, recordAutoChoice } from './autopilot-records.ts';
import { isAcpAgent } from './chat/defs.ts';
import { type ChatStore, message } from './chat/store.ts';
import type { Active } from './chat/turn-state.ts';
import { writesInChange } from './chat/worktree.ts';
import { HostSaveRefusal } from './host-save.ts';
import { mergeHeldCode, mergeWaiting } from './merge-authority.ts';
import { changeHead } from './merge-delegation.ts';
import { mergeText } from './snapshot-view.ts';

class MergeHeld extends AutoAsk {
  head?: string;
  mainDirty?: MainDirtyCheckout;
}
export type MainDirtyWait = { checkout: MainDirtyCheckout; until: number };
export type PauseMerge = ((resume: () => Promise<void>, dirty?: MainDirtyWait) => void) & {
  observeDirty?: ObserveDirtyMain;
};

/** The studio still holds the turn's reservation while Autopilot finishes. */
export function finishAutopilot(
  root: string,
  run: Active,
  store: ChatStore,
  pause?: PauseMerge,
): Promise<void> | undefined {
  if (effectiveLevel(root) !== 'auto' || run.stopped) return;
  // Only Claude Code, Codex and OpenCode are on Autopilot yet.
  if (isAcpAgent(run.chat.agent)) {
    message(run.chat, 'system', autoT('auto.notYet'));
    store.checkpoint(run.chat);
    return;
  }
  if (!run.person?.merge && run.chat.change) {
    if (run.chat.work === 'validation') return;
    if (writesInChange(run.chat)) {
      const end = run.chat.messages.at(-1)?.end;
      if (!end || end.failed || run.startedAt !== undefined) return;
      store.saveRetry(run.chat);
    }
  }
  // Stop and shutdown already abort this turn's controller, including after the agent exits.
  if (run.chat.page === 'prototype' || run.chat.change) run.install ??= new AbortController();
  return performAutopilot(root, run, store, pause);
}

async function performAutopilot(
  root: string,
  run: Active,
  store: ChatStore,
  pause?: PauseMerge,
  expectedHead?: string,
  retriedLock = false,
  waitUntil?: number,
): Promise<void> {
  const allowed = () => !run.stopped && effectiveLevel(root) === 'auto';
  try {
    if (expectedHead && !allowed()) throw new AutoAsk(autoT('auto.failed'));
    if (!readAutoChoices(root)) throw new AutoAsk(autoT('auto.record'));
    const choice =
      run.chat.change && (writesInChange(run.chat) || run.chat.work === 'validation')
        ? await mergedChoice(root, run, allowed, expectedHead, pause?.observeDirty)
        : await automaticLoop(root, run.chat, run.person, allowed, run.install?.signal);
    if (!choice) {
      message(run.chat, 'system', mergeWaiting().detail);
      store.checkpoint(run.chat);
      return;
    }
    // Autopilot's own words for what it did; the agent's choices show as their own lines.
    const asked = run.selection?.asked;
    const note =
      choice.step === 'merge'
        ? autoT('auto.merged', { change: choice.change, command: choice.revert })
        : autoT('auto.saved', {
            step: autoT(`auto.step.${choice.step}`),
            count: asked ? asked.questions?.length || 1 : 0,
          });
    message(run.chat, 'system', note, run.chat.agent);
    store.checkpoint(run.chat);
    recordAutoChoice(root, choice);
  } catch (error) {
    if (error instanceof MergeHeld && (error.mainDirty || !retriedLock)) {
      const { mainDirty } = error;
      if (mainDirty && (!allowed() || run.install?.signal.aborted)) return;
      if (!expectedHead || (mainDirty && waitUntil === undefined)) {
        message(run.chat, 'system', error.message);
        store.checkpoint(run.chat);
      }
      if (pause && run.chat.change) {
        const head =
          expectedHead ??
          error.head ??
          (await changeHead(root, run.chat.change).catch(() => undefined));
        const until = mainDirty ? (waitUntil ?? Date.now() + mainDirtyWaitMs) : waitUntil;
        if (head)
          pause(
            () =>
              performAutopilot(
                root,
                run,
                store,
                pause,
                head,
                mainDirty ? retriedLock : !!expectedHead,
                until,
              ),
            mainDirty && until !== undefined ? { checkout: mainDirty, until } : undefined,
          );
      }
      return;
    }
    const reason =
      error instanceof AutoAsk || error instanceof HostSaveRefusal
        ? error.message
        : autoT('auto.failed');
    ask(run, store, reason);
  }
}

export function ask(run: Active, store: ChatStore, reason: string) {
  message(run.chat, 'system', autoT('auto.ask', { reason }));
  store.checkpoint(run.chat);
}

async function mergedChoice(
  root: string,
  run: Active,
  allowed: () => boolean,
  expectedHead?: string,
  observeDirty?: ObserveDirtyMain,
): Promise<AutoChoice | undefined> {
  const actor = autoPerson(root, run.person, 'build');
  const result = await automaticMerge(
    root,
    run.chat.change as string,
    run.person,
    allowed,
    undefined,
    run.chat.agent,
    run.install?.signal,
    run.chat.id,
    expectedHead,
    observeDirty,
  );
  if (!result.ok) {
    if (result.status === 'pending') return;
    if (expectedHead && result.code === mergeHeldCode) throw new AutoAsk(autoT('auto.failed'));
    const busy = result.diagnostics?.sentence;
    if (
      result.mainDirty ||
      result.code === mergeHeldCode ||
      (expectedHead && (busy === 'change.merge.locked' || busy === 'change.merge.releasing'))
    ) {
      const held = new MergeHeld(mergeText(result));
      held.head = result.mainDirty?.head ?? result.head;
      held.mainDirty = result.mainDirty;
      throw held;
    }
    const reason = mergeText(result);
    throw new AutoAsk(
      result.code && !reason.includes(result.code) ? `${reason} (${result.code})` : reason,
    );
  }
  if (result.revertUnknown) throw new AutoAsk(autoT('auto.revert', { change: run.chat.change }));
  return {
    step: 'merge',
    change: run.chat.change as string,
    agent: run.chat.agent,
    by: actor.by,
    at: new Date().toISOString(),
    commit: result.commit,
    revert: result.revert ?? `git revert -m 1 ${result.commit}`,
  };
}
