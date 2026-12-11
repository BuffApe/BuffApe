// What a planning step's "Your turn" card asks, in order (docs/plans/studio-one-thing.md): the
// step's decisions (the agent's questions and the choices made for the person, as one list), the
// second look's findings, then the step. Pure: the step's chat and review in, the items left out;
// what this page already answered is held here until the next read shows it.
import type { Chat, FreshReview } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import type { OneAnswer, OneDecision, OneItem } from '../studio/loop/one/OneCard.tsx';

export interface OneHandled {
  /** Decisions whose answers went (or wait to go) to the chat, by their id. */
  sent: ReadonlySet<string>;
  /** Findings fixed or left here, before the review read shows it. */
  findings: ReadonlySet<string>;
}

export const noneHandled: OneHandled = { sent: new Set(), findings: new Set() };

export const waitingKey = (waiting: NonNullable<Chat['waiting']>) =>
  `${waiting.turn}@${waiting.at}`;
export const chosenKey = (chosen: NonNullable<Chat['chosen']>) => `${chosen.turn}@${chosen.at}`;

/** The waiting turn's questions; an older turn carries only its first, with no recommendation. */
export function askedQuestions(waiting: NonNullable<Chat['waiting']>) {
  return waiting.questions ?? [{ question: waiting.question }];
}

/**
 * The chat's decisions as one list: an ended turn's questions (a running turn will replace them),
 * then the choices made for the person not yet kept. A kept set stays when `kept` names it (this
 * page kept it and its message has not gone yet), or with `true` (to tell a sent set from a new
 * one). Each decision's id names its set and its place, so an answer outlives a re-read.
 */
export function decisions(chat: Chat | undefined, kept?: true | string): OneDecision[] {
  const waiting = chat?.state === 'running' ? undefined : chat?.waiting;
  const stays = (set: NonNullable<Chat['chosen']>) =>
    !set.kept || kept === true || kept === chosenKey(set);
  const chosen = chat?.chosen && stays(chat.chosen) ? chat.chosen : undefined;
  const asked = waiting ? waitingKey(waiting) : '';
  const chose = chosen ? chosenKey(chosen) : '';
  return [
    ...(waiting ? askedQuestions(waiting) : []).map((q, i) => ({
      kind: 'question' as const,
      id: `ask:${asked}:${i}`,
      ...q,
    })),
    ...(chosen?.items ?? []).map((choice, i) => ({
      kind: 'choice' as const,
      id: `chose:${chose}:${i}`,
      choice,
    })),
  ];
}

export function oneItems(
  chat: Chat | undefined,
  review: FreshReview | undefined,
  handled: OneHandled,
  hasContent: boolean,
  answers: Readonly<Record<string, OneAnswer>> = {},
  /** The set of choices this page kept while its message waits to go. */
  kept?: string,
): OneItem[] {
  const items: OneItem[] = [];
  const open = decisions(chat, kept).filter((decision) => !handled.sent.has(decision.id));
  if (open.length) {
    const given: Record<string, OneAnswer> = {};
    for (const { id } of open) {
      const answer = answers[id];
      if (answer) given[id] = answer;
    }
    items.push({
      kind: 'decide',
      key: open.map((decision) => decision.id).join('|'),
      items: open,
      answers: given,
    });
  }
  // On Autopilot the studio sent the findings itself: the card shows a done line, not the look.
  if (review?.state === 'done' && !review.auto) {
    const findings = review.findings
      .filter((finding) => !finding.answer && !handled.findings.has(finding.id))
      .map(({ id, text }) => ({ id, text }));
    if (findings.length) items.push({ kind: 'look', key: review.at, findings });
  }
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

/**
 * One message for a set of decisions: a line per question and its answer, and a line per choice
 * the person changed, in order. A kept choice says nothing: Keep marks it.
 */
export function decisionsMessage(
  items: readonly OneDecision[],
  answers: Readonly<Record<string, OneAnswer>>,
  t: T,
) {
  return items
    .flatMap((item) => {
      const answer = answers[item.id];
      if (!answer || answer.keep) return [];
      return item.kind === 'question'
        ? [t('studio.one.ask.line', { question: item.question, answer: answer.text })]
        : [t('studio.one.decide.changeLine', { choice: item.choice, answer: answer.text })];
    })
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
