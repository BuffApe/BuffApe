import {
  type OutsideReply,
  outsideReplySchema,
  type StudioState,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useEffect, useState } from 'react';

const READ_LIMIT = 35_000;

/** Read only on the pages that use outside items, separately from the studio poll. */
export function useOutside(
  state: Pick<StudioState, 'outside' | 'viewer'> | null,
  page: string,
  token: string,
  fetch: (url: string, init?: RequestInit) => Promise<Response> = globalThis.fetch,
  /** Raised after a Merge answer (`useOutsideMerge`): read the source again, keeping what shows. */
  epoch = 0,
): OutsideReply | undefined {
  const issues = state?.outside?.issues?.source;
  const changes = state?.outside?.changes?.source;
  const open = page === 'issues' || page === 'work';
  const scope = JSON.stringify([page, token, state?.viewer, issues, changes]);
  const [snapshot, setSnapshot] = useState<{ scope: string; reply: OutsideReply }>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch only asks for a fresh read.
  useEffect(() => {
    setSnapshot((shown) => (shown?.scope === scope ? shown : undefined));
    if (!open || (!issues && !changes)) return;
    const controller = new AbortController();
    let pending = false;
    async function read() {
      if (pending) return;
      pending = true;
      // A read that never settles ends as unknown, so the next poll can run.
      const request = new AbortController();
      const stop = () => request.abort();
      controller.signal.addEventListener('abort', stop);
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<never>((_, fail) => {
        timeout = setTimeout(() => {
          stop();
          fail(new Error('Timeout'));
        }, READ_LIMIT);
      });
      const load = async () => {
        const response = await fetch(workbenchApi.outside, {
          headers: { [workbenchApi.tokenHeader]: token },
          signal: request.signal,
        });
        return response.ok ? outsideReplySchema.parse(await response.json()) : {};
      };
      try {
        const reply = await Promise.race([load(), limit]);
        if (!controller.signal.aborted)
          setSnapshot({ scope, reply: withSources(issues, changes, reply) });
      } catch {
        if (!controller.signal.aborted)
          setSnapshot({ scope, reply: withSources(issues, changes, {}) });
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', stop);
        pending = false;
      }
    }
    void read();
    const timer = setInterval(read, 30_000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [open, scope, token, issues, changes, fetch, epoch]);

  return snapshot?.scope === scope ? snapshot.reply : undefined;
}

function withSources(
  issues: string | undefined,
  changes: string | undefined,
  reply: OutsideReply,
): OutsideReply {
  return {
    ...(issues && {
      issues: reply.issues?.source === issues ? reply.issues : { source: issues, state: 'unknown' },
    }),
    ...(changes && {
      changes:
        reply.changes?.source === changes ? reply.changes : { source: changes, state: 'unknown' },
    }),
  };
}
