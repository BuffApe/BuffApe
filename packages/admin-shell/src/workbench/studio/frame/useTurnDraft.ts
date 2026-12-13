import type { Attachment } from '@buffcore/contracts/workbench';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MarksCard, MarksMessage, TurnControls } from './panelControls.ts';

type Draft = {
  value: string;
  queued?: boolean;
  queueTurn?: string;
  context?: string;
  answerKey?: string;
  focus?: number;
  /** A message of marks: its pictures, its card while it waits, what to do once it went. */
  attachments?: readonly Attachment[];
  card?: MarksCard;
  sent?: () => void;
  /** What was in the box before a message of marks took the queue: it comes back after. */
  typed?: string;
};
type Cell = { draft: Draft; restored?: string };
type Status = 'running' | 'idle' | 'failed';
interface Options {
  owner?: object;
  fallback?: string;
  turn?: string;
  succeeded?: boolean;
  /** The words of a turn the agent never read; the composer takes them back once. */
  unsent?: string;
}
const studios = new WeakMap<object, Map<string, Cell>>();

/** A chat's draft lives for this studio session, including a container remount. */
export function useTurnDraft(
  key: string,
  status: Status,
  send: (text: string, attachments?: readonly Attachment[]) => Promise<boolean>,
  options: Options = {},
) {
  const cell = draftCell(options.owner ?? globalThis.fetch, key, options.fallback);
  const active = useRef<Cell | undefined>(cell);
  const pending = useRef(false);
  const [, render] = useState(0);
  const current = useCallback(() => cell.draft, [cell]);
  const update = useCallback(
    (draft: Draft) => {
      cell.draft = draft;
      if (active.current === cell) render((value) => value + 1);
    },
    [cell],
  );
  useEffect(() => {
    active.current = cell;
    return () => {
      active.current = undefined;
      cell.draft = unqueued(cell.draft);
    };
  }, [cell]);
  const submit = async (text: string, given?: Draft) => {
    if (active.current !== cell || pending.current || status === 'running') return false;
    pending.current = true;
    const draft = given ?? current();
    // The words move into the chat at once (shown as sending), so the box clears now. A refused
    // or interrupted send never loses them: they come back first, then anything typed meanwhile.
    // A message of marks leaves the box the words that were in it before the marks took over.
    update({ value: draft.card ? (draft.typed ?? '') : '' });
    let ok = false;
    try {
      const words = draft.context ? `${draft.context}\n\n${text}` : text;
      ok = await (draft.attachments ? send(words, draft.attachments) : send(words));
      if (ok) draft.sent?.();
      return ok && active.current === cell;
    } finally {
      pending.current = false;
      // A message of marks that did not go: its marks are still listed, the box kept its words.
      if (!ok && !draft.card)
        update({ ...draft, queued: false, value: withTyped(draft.value, current().value) });
    }
  };
  /** One message of marks: sent now, or, while a turn runs, queued as one card. */
  const marks = (message: MarksMessage) => {
    const base = unqueued(current());
    const next = {
      ...base,
      ...message,
      value: message.text,
      typed: base.value,
      context: undefined,
    };
    if (status === 'running') return update({ ...next, queued: true, queueTurn: options.turn });
    // Sent from the draft it makes: a send that cannot start leaves the box as it was.
    void submit(message.text, next);
  };
  useQueue(status, options, current, update, submit);
  useEffect(() => {
    if (!options.unsent || !options.turn || cell.restored === options.turn || status === 'running')
      return;
    cell.restored = options.turn;
    if (!current().value) update({ ...current(), value: options.unsent });
  });
  const composer = { ...composerFor(current, update, status, options.turn), onMarks: marks };
  const answer = (context: string, key?: string) =>
    update({
      ...current(),
      ...(key === undefined
        ? {}
        : {
            answerKey: key,
            value:
              current().answerKey === undefined || current().answerKey === key
                ? current().value
                : '',
          }),
      queued: false,
      context,
      focus: (current().focus ?? 0) + 1,
    });
  /** A page's button asks the agent: sent now, or, while a turn runs, queued with what was typed. */
  const ask = (text: string) => {
    // Sent beside the box, which keeps what was typed; words that did not go wait in it.
    if (status !== 'running')
      return void send(text).then(
        (ok) => ok || update({ ...current(), value: withTyped(text, current().value) }),
      );
    const draft = unqueued(current());
    update({
      ...draft,
      value: withTyped(text, draft.value),
      queued: true,
      queueTurn: options.turn,
    });
  };
  /** Put the cursor in the box as it is, with no question context (the agent's own question). */
  const focus = () => update({ ...current(), focus: (current().focus ?? 0) + 1 });
  return { composer, send: submit, answer, focus, ask };
}

/** The words of a failed send, then a blank line and what the person typed while it was sending. */
export function withTyped(failed: string, typed: string) {
  return typed ? `${failed}\n\n${typed}` : failed;
}

function useQueue(
  status: Status,
  options: Options,
  current: () => Draft,
  update: (draft: Draft) => void,
  submit: (text: string) => Promise<boolean>,
) {
  useEffect(() => {
    const draft = current();
    const sameTurn = draft.queueTurn === options.turn;
    if (!draft.queued || (status === 'running' && sameTurn)) return;
    const goes = sameTurn && status === 'idle' && options.succeeded;
    // A queued message goes whole (a message of marks keeps its pictures); else it is let go.
    update(goes ? { ...draft, queued: false } : unqueued(draft));
    if (goes) void submit(draft.value.trim());
  });
}

/** Out of the queue; a message of marks gives the box back what was in it (the marks stay listed). */
function unqueued(draft: Draft): Draft {
  if (!draft.card) return { ...draft, queued: false };
  const { card: _card, attachments: _attachments, sent: _sent, typed, ...rest } = draft;
  return { ...rest, value: typed ?? '', queued: false };
}

function draftCell(owner: object, key: string, fallback?: string): Cell {
  let drafts = studios.get(owner);
  if (!drafts) {
    drafts = new Map();
    studios.set(owner, drafts);
  }
  let cell = drafts.get(key);
  if (!cell) {
    cell = (fallback && drafts.get(fallback)) || { draft: { value: '' } };
    drafts.set(key, cell);
    if (fallback && fallback !== key) drafts.delete(fallback);
  }
  return cell;
}

function composerFor(
  current: () => Draft,
  update: (draft: Draft) => void,
  status: Status,
  turn?: string,
): NonNullable<TurnControls['composer']> {
  return {
    ...current(),
    onChange: (value) => update({ ...current(), value, queued: false }),
    onQueue: () => {
      if (status === 'running' && current().value.trim())
        update({ ...current(), queued: true, queueTurn: turn });
    },
    onUnqueue: () => update(unqueued(current())),
  };
}
