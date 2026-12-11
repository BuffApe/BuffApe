// The one press that answers a step's decisions: it keeps the choices made for the person (Keep, on
// the chat's own route) and sends every other answer as one message, so one agent turn. Kept once,
// even when the message is tried again.
import type { Chat } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import type { OneAnswer, OneDecision, OneItem } from '../studio/loop/one/OneCard.tsx';
import { chosenKey, decisions, decisionsMessage } from './one-card.ts';
import type { StepJob } from './step-queue.ts';

export interface DecideInput {
  items: readonly OneDecision[];
  answers: Readonly<Record<string, OneAnswer>>;
  chat: Chat;
  t: T;
  /** The chat's latest read, to drop a press whose decisions a newer turn replaced. */
  latest: () => Chat | undefined;
  keep?: (chat: string, turn: string) => Promise<boolean>;
  /** The Keep already went for these choices (an earlier press, before a reload): never again. */
  kept?: boolean;
  /** The Keep went: remembered, so that a retry sends every line and keeps nothing twice. */
  onKept?: () => void;
  send?: (text: string) => unknown;
  /** Once everything went: the answers held for this set are no longer needed. */
  went: () => void;
}

/** The lines the person wrote in their own words: a changed choice, an answer not recommended. */
export function ownWords(
  items: readonly OneDecision[],
  answers: Readonly<Record<string, OneAnswer>>,
  t: T,
) {
  const own = items.filter(
    (item) => item.kind === 'choice' || answers[item.id]?.text !== item.recommend,
  );
  return decisionsMessage(own, answers, t);
}

export function decideJob(input: DecideInput): Omit<StepJob, 'id' | 'mark' | 'unmark'> {
  const { items, answers, chat, t, keep, send } = input;
  const message = decisionsMessage(items, answers, t);
  const turn = items.some((item) => item.kind === 'choice') ? chat.chosen?.turn : undefined;
  let kept = !turn || !keep || !!input.kept;
  return {
    kind: message ? 'answers' : 'keep',
    count: items.length,
    text: message,
    message,
    items: message ? message.split('\n') : [],
    back: ownWords(items, answers, t) || undefined,
    act: async () => {
      if (!kept && turn && keep) {
        if (!(await keep(chat.id, turn))) return false;
        kept = true;
        input.onKept?.();
      }
      if (message && (!send || (await send(message)) === false)) return false;
      input.went();
      return true;
    },
    // A newer turn replaced these decisions: the press drops, the new ones show, and the person's
    // own words come back in the box (`back`).
    stale: () => {
      const now = new Set(decisions(input.latest(), true).map((item) => item.id));
      return items.some((item) => !now.has(item.id));
    },
  };
}

export interface DecidePressInput {
  /** What the card asks now: only a list of decisions answers here. */
  item: OneItem | undefined;
  chat: Chat | undefined;
  sending: boolean;
  t: T;
  latest: () => Chat | undefined;
  /** The answers held for the chat, by decision id. */
  held: {
    kept?: string;
    set: (id: string, answer: OneAnswer, ids: readonly string[]) => void;
    keptSet: (set: string) => void;
    drop: (ids: readonly string[]) => void;
  };
  keep?: (chat: string, turn: string) => Promise<boolean>;
  send?: (text: string) => unknown;
  /** Marks (or unmarks) a set's decisions as sent or waiting to go. */
  setSent: (ids: readonly string[], on: boolean) => void;
  /** Sends the press now, or puts it in the line behind the agent's turn. */
  push: (job: Omit<StepJob, 'id'>) => Promise<void> | undefined;
}

/** The card's decision presses: keep one answer, then send them all at once. */
export function decidePresses(input: DecidePressInput) {
  const { item, chat, t } = input;
  const onAnswer = (id: string, answer: OneAnswer) => {
    if (item?.kind !== 'decide') return;
    input.held.set(
      id,
      answer,
      item.items.map((decision) => decision.id),
    );
  };
  // Every answer at once: the kept choices are kept and the rest goes as one message, one turn.
  const onSendAnswers = () => {
    if (item?.kind !== 'decide' || !chat || input.sending) return;
    const ids = item.items.map((decision) => decision.id);
    if (ids.some((id) => !item.answers[id])) return;
    const set = chat.chosen && chosenKey(chat.chosen);
    return input.push({
      ...decideJob({
        items: item.items,
        answers: item.answers,
        chat,
        t,
        latest: input.latest,
        keep: input.keep,
        kept: !!set && input.held.kept === set,
        onKept: () => set && input.held.keptSet(set),
        send: input.send,
        went: () => input.held.drop(ids),
      }),
      forget: () => input.held.drop(ids),
      mark: () => input.setSent(ids, true),
      unmark: () => input.setSent(ids, false),
    });
  };
  return { onAnswer, onSendAnswers };
}
