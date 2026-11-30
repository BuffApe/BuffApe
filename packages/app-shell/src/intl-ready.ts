import { useEffect, useState } from 'react';

// A load that settled stays ready, so a remount draws at once.
const settled = new WeakSet<Promise<void>>();

/** Keep views from rendering while the native Intl constructors and locale data load. */
export function useIntlReady(pending: Promise<void> | undefined): boolean {
  const [ready, setReady] = useState(() => !pending || settled.has(pending));
  useEffect(() => {
    if (!pending) return;
    let mounted = true;
    void pending.then(() => {
      settled.add(pending);
      if (mounted) setReady(true);
    });
    return () => {
      mounted = false;
    };
  }, [pending]);
  return ready;
}
