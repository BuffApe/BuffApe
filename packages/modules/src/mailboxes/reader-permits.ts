/** FIFO permits for connects and reading rounds. A waiter can be cancelled before it runs. */
export function permits(limit: number) {
  let used = 0;
  const waiters = new Set<() => void>();
  return async <T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | undefined> => {
    if (signal.aborted) return;
    if (used < limit) used++;
    else {
      const granted = await new Promise<boolean>((resolve) => {
        const finish = (granted: boolean) => {
          waiters.delete(grant);
          signal.removeEventListener('abort', cancel);
          resolve(granted);
        };
        const grant = () => finish(true);
        const cancel = () => finish(false);
        waiters.add(grant);
        signal.addEventListener('abort', cancel, { once: true });
      });
      if (!granted) return;
    }
    try {
      if (!signal.aborted) return await work();
    } finally {
      const next = waiters.values().next().value;
      if (next) next();
      else used--;
    }
  };
}
