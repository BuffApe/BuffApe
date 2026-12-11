// The container of a planning step's "Your turn" card: it reads the step's chat and second look,
// keeps what this page answered until the next read shows it, sends each answer to the step's
// chat (queued while the agent works), and folds what is done into one line each.
import type { Chat, ReviewStep } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import type { OneCardProps, OneDone, OneFinding } from '../studio/loop/one/OneCard.tsx';
import { saveNext } from '../studio/loop/one/StepTurn.tsx';
import type { StepDraft } from '../studio/loop/SaveStep.tsx';
import type { StudioActions } from './actions.ts';
import { useFresh } from './fresh.ts';
import { useOneAnswers } from './one-answers.ts';
import {
  autoSent,
  autoTook,
  fixMessage,
  noneHandled,
  type OneHandled,
  oneItems,
  turnStart,
  turnsStarted,
} from './one-card.ts';
import { decidePresses } from './one-decide.ts';
import { RETRIES, type Started, turnEnded, useNow } from './one-turn.ts';
import { type StepJob, useStepQueue } from './step-queue.ts';

export interface OneCardInput {
  step: ReviewStep;
  actions: StudioActions;
  /** The step's own chat, as the panel reads it (its questions and choices). */
  chat?: Chat;
  /** The chat was read: until then, and until the second look is read, the card asks nothing. */
  chatRead: boolean;
  agent: string;
  hasContent: boolean;
  /** The step's turn runs, as the studio's poll says. */
  writing: boolean;
  /** Another chat works on the same tree: what is pressed waits for it too. */
  held: boolean;
  /** The latest studio read: a press that did not go is tried again on a newer one. */
  read: unknown;
  draft: StepDraft;
  onNext?: (label: string) => void;
  /** A message to the step's chat; `false` when it did not go. */
  send?: (text: string, fresh?: true) => unknown;
}

let jobs = 0;

export function useOneCard(input: OneCardInput): OneCardProps {
  const t = useT();
  const { step, actions, chat, agent, send } = input;
  const { reply, refresh, read: reviewRead } = useFresh(actions, step);
  const review = reply?.review;
  const [handled, setHandled] = useState<OneHandled>(noneHandled);
  const held = useOneAnswers(chat?.id);
  const [done, setDone] = useState<readonly OneDone[]>([]);
  const [started, setStarted] = useState<Started>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  /** A fix's answer the studio refused: said on that second look's card only, never another's. */
  const [refused, setRefused] = useState<{ text: string; look?: string }>();
  /** Words back in the box: a reply that did not go, or own words whose question was replaced. */
  const [back, setBack] = useState<{ text: string; again?: true }>();
  const unfixed = useRef(new Map<string, Started>());
  const latest = useRef(chat);
  latest.current = chat;
  const addDone = (line: Omit<OneDone, 'key'>) =>
    setDone((old) => [...old, { ...line, key: `done-${++jobs}` }]);
  const ended = turnEnded(started, chat);
  useEffect(() => {
    if (!started || !ended) return;
    const count = started.items.length;
    if (started.kind === 'fix' && !ended.failed)
      addDone({ kind: 'fixed', count, seconds: ended.seconds });
    if (started.kind === 'fix' && ended.failed) {
      const key = `done-${++jobs}`;
      unfixed.current.set(key, started);
      setDone((old) => [...old, { key, kind: 'unfixed', count }]);
    }
    setStarted(undefined);
  });
  const running = chat?.state === 'running' || input.writing || (!!started && !ended);
  const busy = running || sending || input.held;
  const read = useRef(input.read);
  read.current = input.read;

  // What a press answered is gone: it drops, and the person's own words come back in the box.
  const dropped = (job: StepJob) => {
    job.unmark();
    if (!job.back) return;
    // The box holds the only copy of those words: the card forgets the set's answers and its Keep.
    job.forget?.();
    setBack({ text: job.back, again: true });
  };
  const run = async (job: StepJob) => {
    setError(undefined);
    setRefused(undefined);
    if (job.stale?.()) return dropped(job);
    setSending(true);
    const turns = turnsStarted(latest.current);
    const message = () => send?.(job.message, job.fresh ? true : undefined);
    const went = job.act ? await job.act() : !!send && (await message()) !== false;
    setSending(false);
    if (!went) {
      if (job.stale?.()) return dropped(job);
      // A busy tree (another step's turn) only delays the press: it waits for a newer read.
      if ((job.tries ?? 0) < RETRIES) return queue.requeue(job, read.current);
      job.unmark();
      // What the person typed goes back in the box, to send again.
      if (job.kind === 'reply') setBack({ text: job.text ?? job.message });
      return setError(t('studio.one.failed'));
    }
    job.mark();
    if (job.kind === 'answers') addDone({ kind: 'answered', count: job.count });
    if (job.kind === 'keep') return addDone({ kind: 'kept', count: job.count });
    const kind = job.kind === 'reply' ? 'step' : job.kind;
    const items = job.kind === 'reply' ? [] : job.items;
    setStarted({ kind, items, message: job.message, at: Date.now(), turns });
    // Taken records the person's choice once the fix is on its way; a refusal keeps the findings.
    for (const [ids, answer] of [
      [job.take, 'take'],
      [job.leave, 'leave'],
    ] as const) {
      const said = ids?.length ? await actions.fresh?.answers(step, ids, answer) : true;
      if (said === true) continue;
      findings(ids ?? [], false)();
      // A newer second look replaced those findings, or Autopilot sent them (the card then shows
      // no look to say it on): the fix went, and there is nothing to say.
      const now = await refresh();
      if (now && now.review?.at !== job.look) continue;
      setRefused({ text: said || t('studio.one.failed'), look: job.look });
    }
    if (job.take || job.leave) void refresh();
  };
  const queue = useStepQueue(busy, input.read, run);

  // The card waits for its first reads: it never shows the step, then the question it missed.
  const items =
    input.chatRead && reviewRead
      ? oneItems(
          chat,
          review,
          handled,
          input.hasContent || saveNext(input.draft),
          held.answers,
          held.kept,
        )
      : [];
  const item = items[0];
  const findings = (ids: readonly string[], on: boolean) => () =>
    setHandled((old) => {
      const next = new Set(old.findings);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return { ...old, findings: next };
    });
  const job = (fields: Omit<StepJob, 'id' | 'mark' | 'unmark'> & Partial<StepJob>): StepJob => ({
    mark: () => {},
    unmark: () => {},
    ...fields,
    id: `job-${++jobs}`,
  });

  const { onAnswer, onSendAnswers } = decidePresses({
    item,
    chat,
    sending,
    t,
    latest: () => latest.current,
    held,
    keep: actions.keepChosen,
    send: send && ((text) => send(text)),
    setSent: (ids, on) =>
      setHandled((old) => {
        const next = new Set(old.sent);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return { ...old, sent: next };
      }),
    push: (fields) => queue.push(job(fields)),
  });
  const onFix = (fix: readonly OneFinding[], leave: readonly OneFinding[]) => {
    const ids = [...fix, ...leave].map((finding) => finding.id);
    queue.push(
      job({
        kind: 'fix',
        count: fix.length,
        message: fixMessage(fix, t),
        fresh: true,
        items: fix.map((finding) => finding.text),
        take: fix.map((finding) => finding.id),
        leave: leave.map((finding) => finding.id),
        look: item?.kind === 'look' ? item.key : undefined,
        mark: findings(ids, true),
        unmark: findings(ids, false),
      }),
    );
  };
  const onSkip = async (leave: readonly OneFinding[]) => {
    setError(undefined);
    setSending(true);
    const ids = leave.map((finding) => finding.id);
    const went = await actions.fresh?.answers(step, ids, 'leave');
    setSending(false);
    if (went !== true && autoTook((await refresh())?.review, ids)) return;
    if (went !== true) return setError(went || t('studio.one.failed'));
    findings(ids, true)();
    addDone({ kind: 'skipped', count: ids.length });
    void refresh();
  };
  const onReply = (text: string) => {
    setBack(undefined);
    queue.push(job({ kind: 'reply', count: 1, text, message: text, items: [] }));
  };
  const onRetry = (key: string) => {
    const failed = unfixed.current.get(key);
    const line = done.find((done) => done.key === key);
    if (!failed || !line) return;
    unfixed.current.delete(key);
    const { message, items } = failed;
    // The failed line goes once the fix is on its way, and comes back if it never goes.
    const mark = () => setDone((old) => old.filter((done) => done.key !== key));
    const unmark = () => {
      unfixed.current.set(key, failed);
      setDone((old) => (old.some((done) => done.key === key) ? old : [...old, line]));
    };
    const count = items.length;
    queue.push(job({ kind: 'fix', count, message, fresh: true, items, mark, unmark }));
  };
  const onAgain = async () => {
    setError(undefined);
    setSending(true);
    const said = await actions.fresh?.again(step);
    setSending(false);
    if (said !== true) return setError(said || t('studio.one.failed'));
    void refresh();
  };

  const now = useNow(running);
  const since = started?.at ?? turnStart(chat) ?? now;
  return {
    step,
    agent,
    item,
    // What is left on the step: this one of the open ones (no count when it is the only one).
    n: 1,
    total: items.length,
    working: running
      ? {
          kind: started?.kind ?? 'step',
          items: started?.items ?? [],
          seconds: Math.max(0, Math.round((now - since) / 1000)),
        }
      : undefined,
    next: queue.line,
    sending,
    error:
      error ??
      (refused && item?.kind === 'look' && item.key === refused.look ? refused.text : undefined) ??
      input.draft.error,
    // What Autopilot sent from the second look is done, never an open item.
    done: [...autoSent(review), ...done],
    reviewing: review?.state === 'running',
    draft: input.draft,
    onNext: input.onNext,
    onAnswer: send || actions.keepChosen ? onAnswer : undefined,
    onSendAnswers: send || actions.keepChosen ? onSendAnswers : undefined,
    onFix: send && actions.fresh ? onFix : undefined,
    onSkip: actions.fresh ? onSkip : undefined,
    onReply: send ? onReply : undefined,
    onCancel: queue.cancel,
    onAgain:
      actions.fresh && review && review.state !== 'running' && !running && !sending
        ? () => void onAgain()
        : undefined,
    onRetry: send ? onRetry : undefined,
    back: back?.text,
    backNote: back?.again && t('studio.one.decide.again', { agent }),
    onBack: () => setBack(undefined),
  };
}
