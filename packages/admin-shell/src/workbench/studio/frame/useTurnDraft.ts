import { useCallback, useEffect, useRef, useState } from 'react';
import type { TurnControls } from './panelControls.ts';

type Draft = {
  value: string;
  queued?: boolean;
  queueTurn?: string;
  context?: string;
  answerKey?: string;
  focus?: number;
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
  send: (text: string) => Promise<boolean>,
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
      cell.draft = { ...cell.draft, queued: false };
    };
  }, [cell]);
  const submit = async (text: string) => {
    if (active.current !== cell || pending.current || status === 'running') return false;
    pending.current = true;
    const draft = current();
    // The words move into the chat at once (shown as sending), so the box clears now. A refused
    // or interrupted send never loses them: they come back first, then anything typed meanwhile.
    update({ value: '' });
    let ok = false;
    try {
      ok = await send(draft.context ? `${draft.context}\n\n${text}` : text);
      return ok && active.current === cell;
    } finally {
      pending.current = false;
      if (!ok) update({ ...draft, queued: false, value: withTyped(draft.value, current().value) });
    }
  };
  useQueue(status, options, current, update, submit);
  useEffect(() => {
    if (!options.unsent || !options.turn || cell.restored === options.turn || status === 'running')
      return;
    cell.restored = options.turn;
    if (!current().value) update({ ...current(), value: options.unsent });
  });
  const composer = composerFor(current, update, status, options.turn);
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
  /** Put the cursor in the box as it is, with no question context (the agent's own question). */
  const focus = () => update({ ...current(), focus: (current().focus ?? 0) + 1 });
  return { composer, send: submit, answer, focus };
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
    update({ ...draft, queued: false });
    if (sameTurn && status === 'idle' && options.succeeded) void submit(draft.value.trim());
  });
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
    onUnqueue: () => update({ ...current(), queued: false }),
  };
}
