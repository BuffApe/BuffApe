import type { ChildProcess } from 'node:child_process';
import type { Chat } from '@buffcore/contracts/workbench';
import { turnFinished } from '../../../usage-events.ts';
import { factsChanged } from '../merge-events.ts';
import { stopTree } from '../runner.ts';
import { askText, endWaiting } from './ask-person.ts';
import type { UnsavedTurn } from './change-save-turn.ts';
import { watchCodexIdle } from './codex-idle.ts';
import { endChosen } from './for-you-lines.ts';
import { recordTurn } from './orphans.ts';
import { plainAgain } from './plain-words.ts';
import type { ChatAdapter } from './prompt.ts';
import { type ChatStore, message } from './store.ts';
import { type TurnResult, watchTurn } from './stream.ts';
import { lineLocale, lineText } from './stream-text.ts';
import { writtenFiles } from './turn-scenes.ts';
import type { Active } from './turn-state.ts';

export function recordTurnEnd(run: Active, failed: boolean, unsaved?: UnsavedTurn): void {
  try {
    recordEnd(run, failed, unsaved);
  } finally {
    // Findings Autopilot holds for this chat, this turn's own included, go once it lets go of it. A
    // fix turn that failed or was stopped before editing any file gives its findings back.
    const first = run.firstMessage ?? run.chat.messages.length;
    const idle = (failed || run.stopped) && writtenFiles(run.chat, first).size === 0;
    run.fresh?.ended?.(run.chat.id, { fromFresh: run.fromFresh === true, idle });
  }
}

function recordEnd(run: Active, failed: boolean, unsaved?: UnsavedTurn): void {
  if (!run.launched || run.startedAt === undefined) return;
  const startedAt = run.startedAt;
  endTurn(run.chat, run.startedAt, run.firstMessage ?? 0, failed, unsaved, run.stopped === true);
  turnFinished(run.chat.agent, startedAt, failed, run.stopped === true);
  const end = run.chat.messages.at(-1)?.end;
  if (end && !failed && !run.stopped && run.scenes?.length) end.scenes = run.scenes;
  // Autopilot's fix turn replaces the person's open questions only with questions of its own.
  const asked = run.selection?.asked;
  if (!run.keepQuestions || (asked && !failed && !run.stopped))
    endWaiting(run.chat, asked, failed || run.stopped === true);
  const chosen = endChosen(
    run.chat,
    run.selection?.chosen,
    run.selection?.record.id,
    failed || run.stopped === true,
  );
  // Words the person may not know send one more turn asking again, once it ends (`askPlainAgain`).
  if (!failed && !run.stopped && !run.again)
    run.plainAgain = plainAgain(asked?.questions ?? [], chosen ?? []);
  if (run.plainAgain) message(run.chat, 'system', askText('ask.againNote'));
  // The turn may have edited files: the unsaved list the studio holds is from before it.
  factsChanged('unsaved');
  delete run.startedAt;
  if (!failed && !run.stopped)
    run.fresh?.afterTurn(run.chat, run.firstMessage ?? 0, startedAt, run.fromFresh === true, {
      person: run.person,
      locale: run.locale,
    });
}

/** End facts come from the studio clock and stored calls, never agent usage or timing. */
export function endTurn(
  chat: Chat,
  startedAt: number,
  firstMessage: number,
  failed: boolean,
  unsaved?: UnsavedTurn,
  stopped = false,
): void {
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const refused = chat.messages.slice(firstMessage).filter((m) => m.tool?.refused).length;
  const locale = lineLocale();
  const time =
    seconds < 60
      ? new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: 'second',
          unitDisplay: 'short',
        }).format(seconds)
      : `${new Intl.NumberFormat(locale).format(Math.floor(seconds / 60))}:${new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(seconds % 60)}`;
  const text = lineText(failed ? 'chat.lines.failed' : 'chat.lines.end', { time });
  message(
    chat,
    'system',
    refused ? `${text} · ${lineText('chat.lines.count', { count: refused })}` : text,
    chat.agent,
  );
  const end = chat.messages.at(-1) as Chat['messages'][number];
  end.end = {
    seconds,
    ...(refused ? { refused } : {}),
    ...(failed ? { failed } : {}),
    ...(stopped ? { stopped } : {}),
  };
  if (unsaved) end.end.unsaved = unsaved;
}

/** Defer a fast wrapper exit until its real process has been identified and recorded. */
export function watchRecordedTurn(
  child: ChildProcess,
  adapter: ChatAdapter,
  chat: Chat,
  store: ChatStore,
  stopped: () => boolean,
  ended: (result: TurnResult) => Promise<void>,
  stop = stopTree,
  folder = process.cwd(),
  reported?: (text: string) => void,
  freshRetry?: boolean,
): Promise<boolean> {
  let recording = true;
  const recorded = recordTurn(store, chat, child, stop).finally(() => {
    recording = false;
  });
  const idle =
    adapter.id === 'codex' ? watchCodexIdle(child, adapter, chat, store, stopped, stop) : undefined;
  watchTurn(
    child,
    idle?.adapter ?? adapter,
    chat,
    store,
    stopped,
    (result) => {
      const completed = idle?.close() ?? result;
      const close = () => ended(completed).catch(() => store.checkpoint(chat));
      if (recording) void recorded.then(close, close);
      else void close();
    },
    folder,
    reported,
    freshRetry,
  );
  return recorded;
}
