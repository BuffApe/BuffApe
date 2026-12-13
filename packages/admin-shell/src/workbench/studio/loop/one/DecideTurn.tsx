// A step's decisions in one card part: the agent's questions and, on Autopilot, the choices it made
// for the person, one at a time ("2 of 5") with Back. Nothing goes until every one has an answer;
// then a review lists them, and one press sends them all.
import { useLayoutEffect, useState } from 'react';
import { AskTurn, type OneQuestion } from './AskTurn.tsx';
import { ChoicesTurn, type OneAnswer } from './ChoicesTurn.tsx';
import { ReviewTurn } from './ReviewTurn.tsx';

/** One decision: a question the agent asked, or a choice it made; `id` names it in its set. */
export type OneDecision =
  | ({ kind: 'question'; id: string } & OneQuestion)
  | { kind: 'choice'; id: string; choice: string; context?: string };

type Answers = Readonly<Record<string, OneAnswer>>;

/** The first decision still without an answer after `from`, then from the top; else the review. */
export function openAfter(items: readonly OneDecision[], answers: Answers, from: number) {
  const order = [...items.keys()].map((i) => (from + 1 + i) % items.length);
  return order.find((i) => !answers[(items[i] as OneDecision).id]) ?? ('review' as const);
}

export function DecideTurn({
  agent,
  items,
  answers,
  sending,
  start,
  onAnswer,
  onSend,
  onCounted,
}: {
  agent: string;
  items: readonly OneDecision[];
  /** The answers given so far, by decision; they outlive a re-read. */
  answers: Answers;
  sending?: boolean;
  /** Where the card opens (a scene or a test); by default the first without an answer. */
  start?: number | 'review';
  onAnswer?: (id: string, answer: OneAnswer) => void;
  /** Its promise, while the answers go, keeps the button busy. */
  onSend?: () => unknown;
  /** Whether a decision shows its own "n of total": the card then shows no second counter. */
  onCounted?: (counted: boolean) => void;
}) {
  const [at, setAt] = useState<number | 'review'>(() => start ?? openAfter(items, answers, -1));
  const item = at === 'review' ? undefined : items[at];
  const counted = !!item && items.length > 1;
  // Before the card is painted: it never shows two counters, even for a frame.
  useLayoutEffect(() => onCounted?.(counted), [counted, onCounted]);
  if (!item || at === 'review')
    return (
      <ReviewTurn
        agent={agent}
        items={items}
        answers={answers}
        sending={sending}
        onChange={setAt}
        onSend={onSend}
        onBack={() => setAt(items.length - 1)}
      />
    );
  const answer =
    onAnswer &&
    ((given: OneAnswer) => {
      onAnswer(item.id, given);
      setAt(openAfter(items, { ...answers, [item.id]: given }, at));
    });
  const place = { agent, n: at + 1, total: items.length };
  const onBack = at > 0 ? () => setAt(at - 1) : undefined;
  const given = answers[item.id];
  return item.kind === 'question' ? (
    <AskTurn
      key={item.id}
      {...place}
      question={item}
      answer={given?.text}
      onAnswer={answer && ((text) => answer({ text }))}
      onBack={onBack}
    />
  ) : (
    <ChoicesTurn
      key={item.id}
      {...place}
      choice={item.choice}
      context={item.context}
      answer={given}
      onAnswer={answer}
      onBack={onBack}
    />
  );
}
