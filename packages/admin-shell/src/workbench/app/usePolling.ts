import { useCallback, useEffect, useRef } from 'react';

const visible = () => document.visibilityState !== 'hidden';

/** Visibility and focus can both report the same return. */
export function watchTabReturn(back: () => void, hide?: () => void) {
  let away = !visible() || !document.hasFocus();
  const blur = () => {
    away = true;
  };
  const wake = () => {
    if (!visible()) {
      blur();
      hide?.();
    } else if (away) {
      away = false;
      back();
    }
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('blur', blur);
  return () => {
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('focus', wake);
    window.removeEventListener('blur', blur);
  };
}

/** One reader per endpoint. Explicit refreshes during a read share one fresh follow-up. */
export function usePolling<T>(
  read: (signal: AbortSignal, replaced: Promise<undefined>) => Promise<T>,
  every: number,
  onFailure?: () => void,
  key?: string,
  /** How long one read may take before it counts as a failure, asked as each read starts. */
  limit: () => number = () => 10_000,
  onReturn?: () => void,
) {
  const options = useRef({ read, every, onFailure, limit, onReturn });
  options.current = { read, every, onFailure, limit, onReturn };
  const refresh = useRef<(() => Promise<T | undefined>) | undefined>(undefined);
  const reschedule = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    void key;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let pending: Promise<T | undefined> | undefined;
    let replace: (() => void) | undefined;
    let queued = false;
    let returned = false;
    let failures = 0;
    const schedule = () => {
      if (disposed || !visible()) return;
      const delay = queued ? 0 : Math.min(30_000, options.current.every * 2 ** failures);
      timer = setTimeout(() => void run(), delay);
    };
    const once = async () => {
      const request = new AbortController();
      controller = request;
      const fail = () => {
        if (disposed) return;
        failures = Math.min(failures + 1, 30);
        options.current.onFailure?.();
      };
      const timeout = setTimeout(() => {
        fail();
        request.abort();
      }, options.current.limit());
      try {
        let release!: () => void;
        const replaced = new Promise<undefined>((resolve) => {
          release = () => resolve(undefined);
        });
        const reply = options.current.read(request.signal, replaced);
        replace = () => {
          clearTimeout(timeout);
          request.abort();
          release();
        };
        const answer = await Promise.race([reply, replaced]);
        if (request.signal.aborted) return;
        failures = 0;
        return answer;
      } catch {
        if (!request.signal.aborted) fail();
      } finally {
        replace = undefined;
        clearTimeout(timeout);
        request.abort();
      }
    };
    const drain = async () => {
      let answer = await once();
      // Keep refresh callers waiting for a replacement even when a follow-up was already running.
      for (let followed = false; queued && (!followed || returned) && !disposed && visible(); ) {
        queued = false;
        returned = false;
        followed = true;
        answer = await once();
      }
      pending = undefined;
      schedule();
      // A refresh during the follow-up invalidates its answer and queues a fresh read.
      return queued ? undefined : answer;
    };
    const run = (): Promise<T | undefined> => {
      clearTimeout(timer);
      if (disposed || !visible()) return Promise.resolve(undefined);
      if (pending) {
        queued = true;
        return pending;
      }
      queued = false;
      returned = false;
      let resolve: (answer: T | undefined) => void = () => {};
      pending = new Promise((done) => {
        resolve = done;
      });
      void drain().then(resolve);
      return pending;
    };
    refresh.current = run;
    reschedule.current = () => {
      if (pending) return;
      clearTimeout(timer);
      schedule();
    };
    const unwatch = watchTabReturn(
      () => {
        returned = !!pending;
        replace?.();
        options.current.onReturn?.();
        void run();
      },
      () => clearTimeout(timer),
    );
    void run();
    return () => {
      disposed = true;
      refresh.current = undefined;
      reschedule.current = undefined;
      clearTimeout(timer);
      controller?.abort();
      unwatch();
    };
  }, [key]);
  useEffect(() => {
    void every;
    reschedule.current?.();
  }, [every]);
  return useCallback(async () => refresh.current?.(), []);
}
