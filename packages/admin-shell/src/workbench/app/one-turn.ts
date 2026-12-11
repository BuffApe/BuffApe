// The turn a planning step's card started: what it works on, when it ended, and a clock for it.
import type { Chat } from '@buffcore/contracts/workbench';
import { useEffect, useState } from 'react';
import { lastEnd, turnsStarted } from './one-card.ts';

/** The turn this page started: what it works on, since when, and the turns before it. */
export interface Started {
  kind: 'fix' | 'answers' | 'step';
  items: readonly string[];
  /** A fix's message, sent again by Try again if its turn fails. */
  message: string;
  at: number;
  turns: number;
}

/** A press that did not go is tried three times in all, each on a newer read, then said. */
export const RETRIES = 2;

/**
 * A turn this page started has ended once the chat shows the person's message and its end; one
 * that failed before it began has no end, only the failed chat.
 */
export function turnEnded(started: Started | undefined, chat: Chat | undefined) {
  if (!started || turnsStarted(chat) <= started.turns) return undefined;
  return lastEnd(chat) ?? (chat?.state === 'failed' ? { seconds: 0, failed: true } : undefined);
}

export function useNow(ticking: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}
