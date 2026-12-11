// The person's answers to a step's decisions, kept until they go: a poll, a re-read or the page
// drawn again never loses them. One record per chat in the tab's session storage, by each
// decision's id (its set and its place), holding only the decisions the card still asks. Beside
// it, the set of choices whose Keep already went while its message has not: a retry or a reload
// sends every line again, the changes too, and never keeps twice.
import { useCallback, useState } from 'react';
import type { OneAnswer } from '../studio/loop/one/OneCard.tsx';

type Answers = Readonly<Record<string, OneAnswer>>;
const slot = (chat: string) => `ape.one.answers.${chat}`;
const keptSlot = (chat: string) => `ape.one.kept.${chat}`;

function isAnswer(value: unknown): value is OneAnswer {
  if (!value || typeof value !== 'object') return false;
  const { text, keep } = value as Record<string, unknown>;
  return typeof text === 'string' && (keep === undefined || keep === true);
}

export function readAnswers(chat: string | undefined): Answers {
  if (!chat) return {};
  try {
    const raw = globalThis.sessionStorage?.getItem(slot(chat));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => isAnswer(value)));
  } catch {
    return {};
  }
}

function readKept(chat: string | undefined): string | undefined {
  if (!chat) return undefined;
  try {
    return globalThis.sessionStorage?.getItem(keptSlot(chat)) ?? undefined;
  } catch {
    return undefined;
  }
}

function write(chat: string, { answers, kept }: Held) {
  try {
    if (Object.keys(answers).length)
      globalThis.sessionStorage?.setItem(slot(chat), JSON.stringify(answers));
    else globalThis.sessionStorage?.removeItem(slot(chat));
    if (kept) globalThis.sessionStorage?.setItem(keptSlot(chat), kept);
    else globalThis.sessionStorage?.removeItem(keptSlot(chat));
  } catch {
    // Storage refused (private mode, full): the answers still hold while the page is open.
  }
}

interface Held {
  answers: Answers;
  /** The choices' set (its turn and time) whose Keep went before its message did. */
  kept?: string;
}
const readHeld = (chat: string | undefined): Held => ({
  answers: readAnswers(chat),
  kept: readKept(chat),
});

/**
 * The chat's answers, one to set (`ids` are the decisions the card still asks: older ones are
 * dropped), the set whose Keep went (`kept`, marked by `keptSet`), and a drop of those that went.
 */
export function useOneAnswers(chat: string | undefined) {
  const [held, setHeld] = useState<Held & { chat?: string }>(() => ({ chat, ...readHeld(chat) }));
  const now = held.chat === chat ? held : readHeld(chat);
  const change = useCallback(
    (next: (old: Held) => Held) => {
      if (!chat) return;
      setHeld((old) => {
        const held = next(old.chat === chat ? old : readHeld(chat));
        write(chat, held);
        return { chat, ...held };
      });
    },
    [chat],
  );
  return {
    answers: now.answers,
    kept: now.kept,
    set: (id: string, answer: OneAnswer, ids: readonly string[]) =>
      change((old) => ({
        ...old,
        answers: {
          ...Object.fromEntries(Object.entries(old.answers).filter(([key]) => ids.includes(key))),
          [id]: answer,
        },
      })),
    keptSet: (set: string) => change((old) => ({ ...old, kept: set })),
    /** Once a set went: its answers and its Keep's mark are no longer needed. */
    drop: (ids: readonly string[]) =>
      change((old) => ({
        answers: Object.fromEntries(Object.entries(old.answers).filter(([k]) => !ids.includes(k))),
      })),
  };
}
