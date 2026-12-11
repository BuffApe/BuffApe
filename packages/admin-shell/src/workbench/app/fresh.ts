// A fresh agent's turns, as the page reads them: a planning step's review (its findings, fixed or
// left several at once, and asked for again) and the prototype's critique, polled
// from `/api/fresh/:step`; and the review's setting.
import {
  type FreshReply,
  type FreshStep,
  type freshAnswersBody,
  freshReplySchema,
  type ReviewStep,
} from '@buffcore/contracts/workbench';
import { useCallback, useState } from 'react';
import type { z } from 'zod';
import { studioRefusal } from './action-answers.ts';
import type { StudioActions } from './actions.ts';
import { usePolling } from './usePolling.ts';

export interface FreshActions {
  read: (step: FreshStep, signal: AbortSignal) => Promise<FreshReply | undefined>;
  /** Fix (take) or Not now (leave) several findings in one request: true, or the refusal sentence. */
  answers: (
    step: ReviewStep,
    ids: readonly string[],
    answer: 'take' | 'leave',
  ) => Promise<true | string>;
  /** A new second look at the step, on the person's ask: true, or the refusal sentence. */
  again: (step: ReviewStep) => Promise<true | string>;
  /** The fresh look on or off: true once saved, or the refusal sentence ('' when none). */
  setting: (on: boolean) => Promise<true | string>;
}

type Post = (path: string, body: unknown, signal?: AbortSignal, wait?: false) => Promise<unknown>;

export function freshActions(
  fetch: typeof globalThis.fetch,
  headers: HeadersInit,
  post: Post,
): FreshActions {
  return {
    read: async (step, signal) => {
      const res = await fetch(`/api/fresh/${step}`, { headers, signal });
      if (!res.ok) return;
      const reply = freshReplySchema.safeParse(await res.json());
      return reply.success ? reply.data : undefined;
    },
    answers: async (step, ids, answer) => {
      const body: z.infer<typeof freshAnswersBody> = { ids: [...ids], answer };
      const reply = await post(`/api/fresh/${step}/answers`, body, undefined, false);
      return (reply as { ok?: unknown } | undefined)?.ok === true || (studioRefusal(reply) ?? '');
    },
    again: async (step) => {
      // 202 when the review starts or waits its turn; a refusal answers `{ error }`.
      const reply = await post(`/api/fresh/${step}/again`, undefined, undefined, false);
      return reply === undefined ? '' : (studioRefusal(reply) ?? true);
    },
    setting: async (on) => {
      const reply = await post('/api/agents/review', { on });
      return (reply as { ok?: unknown } | undefined)?.ok === true || (studioRefusal(reply) ?? '');
    },
  };
}

/** The step's fresh turn, read every few seconds while the page is open (faster while it runs). */
export function useFresh(actions: StudioActions, step: FreshStep) {
  const [reply, setReply] = useState<FreshReply>();
  const [tried, setTried] = useState(false);
  const read = useCallback(
    async (signal: AbortSignal) => {
      try {
        const next = await actions.fresh?.read(step, signal);
        if (!signal.aborted && next) setReply(next);
        return next;
      } finally {
        if (!signal.aborted) setTried(true);
      }
    },
    [actions.fresh, step],
  );
  const running = reply?.review?.state === 'running' || reply?.critique?.state === 'running';
  const refresh = usePolling(read, running ? 2000 : 5000, undefined, step);
  /** `read`: the first read answered (or failed), so what the step has is known. */
  return { reply, refresh, read: tried || !actions.fresh };
}
