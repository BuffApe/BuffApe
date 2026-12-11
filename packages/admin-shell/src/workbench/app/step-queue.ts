// What a person presses on a planning step's card while its agent works: it waits its turn as a
// "Next" line with Cancel, and goes in order once the turn ends. Nothing is refused for being busy.
import { useEffect, useRef, useState } from 'react';
import type { OneQueued } from '../studio/loop/one/OneCard.tsx';

export interface StepJob extends OneQueued {
  /** What goes to the step's chat, and whether its turn starts no new second look. */
  message: string;
  fresh?: boolean;
  /** The list the card keeps while the agent works on it. */
  items: readonly string[];
  /** A fix's findings: those it takes and those it leaves, answered once it is sent. */
  take?: readonly string[];
  leave?: readonly string[];
  /** The second look those findings came from (its time): a refusal shows only on its card. */
  look?: string;
  /** Instead of a message, the action itself (Keep them): whether it went. */
  act?: () => Promise<boolean>;
  /** What it answered is gone (a newer list of choices): it is dropped, never called an error. */
  stale?: () => boolean;
  /** The person's own words in a dropped press: back in the box, never lost without a word. */
  back?: string;
  /** Once its words are back in the box: what the card held for the press goes, so no line can
   * go twice (from the box and again from the card). */
  forget?: () => void;
  /** Marks what the press answered, once it is sent or waiting; undone by Cancel. */
  mark: () => void;
  unmark: () => void;
  /** Tries that did not go, and the studio read the last one met: it waits for a newer one. */
  tries?: number;
  read?: unknown;
}

/**
 * `run` sends one job. A job that did not go (a turn on the same tree answers busy) comes back to
 * the front of the line (`requeue`) and is tried again on a newer studio read (`read`).
 */
export function useStepQueue(busy: boolean, read: unknown, run: (job: StepJob) => Promise<void>) {
  const [line, setLine] = useState<readonly StepJob[]>([]);
  const running = useRef(run);
  running.current = run;
  useEffect(() => {
    const [first, ...rest] = line;
    if (busy || !first || (first.tries && first.read === read)) return;
    setLine(rest);
    void running.current(first);
  }, [busy, line, read]);
  return {
    line,
    /** Sends now (its promise, for the button's busy state), or waits behind the agent's turn. */
    push: (job: StepJob): Promise<void> | undefined => {
      if (!busy && line.length === 0) return run(job);
      job.mark();
      setLine((old) => [...old, job]);
    },
    requeue: (job: StepJob, at: unknown) => {
      job.mark();
      setLine((old) => [{ ...job, tries: (job.tries ?? 0) + 1, read: at }, ...old]);
    },
    cancel: (id: string) => {
      line.find((job) => job.id === id)?.unmark();
      setLine((old) => old.filter((job) => job.id !== id));
    },
  };
}
