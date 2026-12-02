// A fresh agent's turns, as the page reads them: a planning step's review (its findings, Take and
// Leave) and the prototype's critique, polled from `/api/fresh/:step`; and the review's setting.
import {
  type FreshReply,
  type FreshStep,
  freshReplySchema,
  type ReviewStep,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useCallback, useState } from 'react';
import type { FreshLook } from '../studio/loop/FreshLookPanel.tsx';
import type { StudioActions } from './actions.ts';
import { usePolling } from './usePolling.ts';

export interface FreshActions {
  read: (step: FreshStep, signal: AbortSignal) => Promise<FreshReply | undefined>;
  answer: (step: ReviewStep, id: string, answer: 'take' | 'leave') => Promise<boolean>;
  setting: (on: boolean) => void;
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
    answer: async (step, id, answer) => {
      const reply = await post(`/api/fresh/${step}/answer`, { id, answer }, undefined, false);
      return (reply as { ok?: unknown } | undefined)?.ok === true;
    },
    setting: (on) => void post('/api/agents/review', { on }),
  };
}

/** The step's fresh turn, read every few seconds while the page is open (faster while it runs). */
export function useFresh(actions: StudioActions, step: FreshStep) {
  const [reply, setReply] = useState<FreshReply>();
  const read = useCallback(
    async (signal: AbortSignal) => {
      const next = await actions.fresh?.read(step, signal);
      if (!signal.aborted && next) setReply(next);
      return next;
    },
    [actions.fresh, step],
  );
  const running = reply?.review?.state === 'running' || reply?.critique?.state === 'running';
  const refresh = usePolling(read, running ? 2000 : 5000, undefined, step);
  return { reply, refresh };
}

/**
 * A planning step's findings with Take and Leave. Take sends the finding to the step's chat as the
 * person's next message; only a message that was sent marks it taken.
 */
export function useFreshLook(
  actions: StudioActions,
  step: ReviewStep,
  agent: string,
  send?: (text: string) => unknown,
): FreshLook | undefined {
  const t = useT();
  const { reply, refresh } = useFresh(actions, step);
  const [busy, setBusy] = useState<string>();
  const fresh = actions.fresh;
  if (!fresh || !reply?.review) return;
  const answer = async (id: string, choice: 'take' | 'leave') => {
    if (await fresh.answer(step, id, choice)) await refresh();
  };
  return {
    review: reply.review,
    agent,
    busy,
    onTake: send
      ? async (finding) => {
          const sent = await send(t('studio.fresh.message', { finding: finding.text }));
          if (sent === false) return setBusy(finding.id);
          setBusy(undefined);
          await answer(finding.id, 'take');
        }
      : undefined,
    onLeave: (finding) => void answer(finding.id, 'leave'),
  };
}
