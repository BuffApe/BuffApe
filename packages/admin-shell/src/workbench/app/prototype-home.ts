import { workbenchApi } from '@buffcore/contracts/workbench';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { watchTabReturn } from './usePolling.ts';

const fact = z.object({ prototypeHome: z.boolean() });
export type HomeRead = (signal: AbortSignal) => Promise<boolean | undefined>;
export type HomeSource = 'loading' | 'present' | 'missing' | 'failed';

/** Reuses the existing state read; never imports executable product files. */
export function prototypeHomeRead(
  fetch: typeof globalThis.fetch,
  headers: Record<string, string>,
): HomeRead {
  return async (signal) => {
    const response = await fetch(workbenchApi.state, { headers, signal });
    if (!response.ok) return;
    const result = fact.safeParse(await response.json());
    return result.success ? result.data.prototypeHome : undefined;
  };
}

export function usePrototypeHome(read: HomeRead | undefined, identity: string): HomeSource {
  const [answer, setAnswer] = useState<{ read: HomeRead; identity: string; source: HomeSource }>();
  useEffect(() => {
    if (!read) return;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retry = () => {
      setAnswer({ read, identity, source: 'failed' });
      timer = setTimeout(check, 5000);
    };
    const check = () => {
      const controller = new AbortController();
      request = controller;
      timer = setTimeout(() => {
        controller.abort();
        retry();
      }, 10_000);
      void read(controller.signal)
        .catch(() => undefined)
        .then((home) => {
          if (controller.signal.aborted) return;
          clearTimeout(timer);
          timer = undefined;
          if (home === undefined) retry();
          else setAnswer({ read, identity, source: home ? 'present' : 'missing' });
        });
    };
    const unwatch = watchTabReturn(() => {
      if (timer === undefined) return;
      request?.abort();
      clearTimeout(timer);
      check();
    });
    check();
    return () => {
      request?.abort();
      clearTimeout(timer);
      unwatch();
    };
  }, [read, identity]);
  if (!read) return 'failed';
  return answer?.read === read && answer.identity === identity ? answer.source : 'loading';
}
