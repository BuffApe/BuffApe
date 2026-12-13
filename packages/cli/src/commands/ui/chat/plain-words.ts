/**
 * A cheap check on what the agent asks the person and chooses for them, before the person sees it:
 * the plan's own labels (a change or journey number, a file name) and engineering words they may
 * not know. A turn whose lines have any is asked once, in one more turn, to write them again in
 * plain words; that turn's lines are shown as they are, so nothing waits on the check.
 */
import type { AskedQuestion, Attachment, ChosenItem } from '@buffcore/contracts/workbench';
import { askText } from './ask-person.ts';
import type { TurnPerson } from './person.ts';
import { keepQuestionsFor } from './turn-reserve.ts';
import type { Active } from './turn-state.ts';

/** A change, version or other numbered item of the plan (C-013, PV-010), or a journey (J17). */
const LABEL = /\b(?:[A-Z]{1,3}-\d{2,}|J\d{1,3})\b/g;
/** A file name, perhaps with its folders (plan/changes/C-013-teams.md, brief.md). */
const FILE = /(?:[\w-]+\/)*[\w-]+\.(?:md|mdx|ts|tsx|js|jsx|json|ya?ml|sql|css|html)\b/gi;
/** Engineering words, unless a bracket right after explains them. */
const ENGINEERING =
  /\b(?:branch(?:es)?|commits?|committed|schemas?|endpoints?|migrations?|migraci[oó]n(?:es)?|repos?|repositor(?:y|ies|ios?)|worktrees?|pull requests?)\b(?!\s*\()/gi;

type Found = { at: number; word: string };
/** One word inside a longer one: C-013 inside the file name C-013-teams.md. */
const inside = (one: Found, other: Found) =>
  other.word.length > one.word.length &&
  other.at <= one.at &&
  one.at + one.word.length <= other.at + other.word.length;

/** The words in this text a person who is not technical may not know, each once, in order. */
export function unplainWords(text: string): string[] {
  const found = [LABEL, FILE, ENGINEERING].flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match): Found => ({ at: match.index, word: match[0] })),
  );
  const words = found
    .filter((one) => !found.some((other) => inside(one, other)))
    .sort((a, b) => a.at - b.at)
    .map(({ word }) => word);
  return [...new Set(words)];
}

/** Every part of the person's questions and choices the studio shows them. */
const parts = (questions: readonly AskedQuestion[], choices: readonly ChosenItem[]) => [
  ...questions.flatMap((q) => [q.question, q.context ?? '', q.recommend ?? '']),
  ...choices.flatMap((c) => [c.choice, c.context ?? '']),
];

/**
 * The message asking the agent to write its questions and choices again in plain words, when any
 * of them has a word the person may not know; otherwise none.
 */
export function plainAgain(
  questions: readonly AskedQuestion[],
  choices: readonly ChosenItem[],
): string | undefined {
  const words = [...new Set(parts(questions, choices).flatMap(unplainWords))];
  if (!words.length) return;
  return askText('ask.again', { words: words.map((word) => `“${word}”`).join(', ') });
}

/** The studio's chats, as the request to write again sends to them (the ChatEngine). */
export interface AgainChats {
  send(
    id: string,
    text: string,
    attachments: Attachment[],
    contained: boolean,
    person: Partial<TurnPerson> & { locale?: string; again?: boolean },
  ): Promise<boolean | null>;
}

/**
 * Right after a turn whose lines were not plain ended, and before anything else can take its chat:
 * one more turn, for the same person, asks for them again. Its reserve keeps the person's open
 * questions, so a turn that asks none, fails or is refused leaves them as they were.
 */
export function askPlainAgain(run: Active, chats: AgainChats): void {
  const text = run.plainAgain;
  if (!text) return;
  delete run.plainAgain;
  const { signal: _signal, mergeSignal: _merge, ...person } = run.person ?? {};
  const unmark = keepQuestionsFor(run.chat.id);
  const again = { ...person, locale: run.locale, again: true };
  chats.send(run.chat.id, text, [], run.contained, again).then(unmark, unmark);
}
