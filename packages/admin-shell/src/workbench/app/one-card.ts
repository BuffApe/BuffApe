// What a planning step's "Your turn" card asks, in order (docs/plans/studio-one-thing.md): the
// agent's questions, the second look's findings, the choices made for the person, then the step.
// Pure: the step's chat and review in, the items left out; what this page already answered is
// held here until the next read shows it.
import type { Chat, FreshReview } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import type { OneItem } from '../studio/loop/one/OneCard.tsx';

export interface OneHandled {
  /** The answers given so far to one waiting set, by its key. */
  asked?: { key: string; answers: readonly string[] };
  /** Waiting sets whose answers went (or wait to go) to the chat. */
  sent: ReadonlySet<string>;
  /** Findings fixed or left here, before the review read shows it. */
  findings: ReadonlySet<string>;
  /** The chosen set kept here, by its key. */
  kept?: string;
}

export const noneHandled: OneHandled = { sent: new Set(), findings: new Set() };

export const waitingKey = (waiting: NonNullable<Chat['waiting']>) =>
  `${waiting.turn}@${waiting.at}`;
export const chosenKey = (chosen: NonNullable<Chat['chosen']>) => `${chosen.turn}@${chosen.at}`;

/** The waiting turn's questions; an older turn carries only its first, with no recommendation. */
export function askedQuestions(waiting: NonNullable<Chat['waiting']>) {
  return waiting.questions ?? [{ question: waiting.question }];
}

export function oneItems(
  chat: Chat | undefined,
  review: FreshReview | undefined,
  handled: OneHandled,
  hasContent: boolean,
): OneItem[] {
  const items: OneItem[] = [];
  // A running turn will replace its questions; only an ended turn's questions are asked.
  const waiting = chat?.state === 'running' ? undefined : chat?.waiting;
  if (waiting && !handled.sent.has(waitingKey(waiting))) {
    const key = waitingKey(waiting);
    const questions = askedQuestions(waiting);
    const at = handled.asked?.key === key ? handled.asked.answers.length : 0;
    if (at < questions.length) items.push({ kind: 'ask', key, questions, at });
  }
  // On Autopilot the studio sent the findings itself: the card shows a done line, not the look.
  if (review?.state === 'done' && !review.auto) {
    const findings = review.findings
      .filter((finding) => !finding.answer && !handled.findings.has(finding.id))
      .map(({ id, text }) => ({ id, text }));
    if (findings.length) items.push({ kind: 'look', key: review.at, findings });
  }
  const chosen = chat?.chosen;
  if (chosen && !chosen.kept && handled.kept !== chosenKey(chosen))
    items.push({ kind: 'choices', key: chosenKey(chosen), items: chosen.items });
  if (hasContent) items.push({ kind: 'step' });
  return items;
}

/** The findings Autopilot sent to the step's chat, as one done line; none below Autopilot. */
export function autoSent(review: FreshReview | undefined) {
  if (!review?.auto) return [];
  const count = review.findings.filter((finding) => finding.answer === 'taken').length;
  return count ? [{ key: `auto-${review.at}`, kind: 'auto' as const, count }] : [];
}

/** A refused answer whose findings Autopilot already took: the card drops it without a word. */
export function autoTook(review: FreshReview | undefined, ids: readonly string[]) {
  const taken = new Set(
    review?.auto ? review.findings.filter((f) => f.answer === 'taken').map((f) => f.id) : [],
  );
  return ids.length > 0 && ids.every((id) => taken.has(id));
}

/** One message for a set of answers: a line per question and its answer, in order. */
export function answersMessage(
  questions: readonly { question: string }[],
  answers: readonly string[],
  t: T,
) {
  return questions
    .map((q, i) => t('studio.one.ask.line', { question: q.question, answer: answers[i] ?? '' }))
    .join('\n');
}

/** One message for the findings to fix, each on its own line. */
export function fixMessage(findings: readonly { text: string }[], t: T) {
  return [
    t('studio.one.look.message', { count: findings.length }),
    ...findings.map((f) => `- ${f.text}`),
  ].join('\n');
}

/** The person's messages that start a turn (comments never do). */
export const turnsStarted = (chat: Chat | undefined) =>
  chat?.messages.filter((m) => m.from === 'you' && !m.comment).length ?? 0;

/** The end of the chat's last turn, once it ended: its time. */
export function lastEnd(chat: Chat | undefined) {
  if (!chat || chat.state === 'running') return;
  const start = chat.messages.findLastIndex((m) => m.from === 'you' && !m.comment);
  return chat.messages.slice(start + 1).findLast((m) => m.end)?.end;
}

/** When the chat's running turn began, by its person's message. */
export function turnStart(chat: Chat | undefined): number | undefined {
  const at = chat?.messages.findLast((m) => m.from === 'you' && !m.comment)?.at;
  return at ? Date.parse(at) : undefined;
}
