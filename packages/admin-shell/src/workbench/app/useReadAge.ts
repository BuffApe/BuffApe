import { useEffect, useState } from 'react';

const CHECKING_MS = 10_000;
const MINUTE_MS = 60_000;
const OUTAGE_MS = 3 * MINUTE_MS;

/** Age of the latest answer, or of the first read while it is still pending. */
export function useReadAge(since: number) {
  const [, setClock] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = performance.now();
      const age = now - since;
      const next =
        age < CHECKING_MS
          ? CHECKING_MS
          : age < OUTAGE_MS
            ? OUTAGE_MS
            : (Math.floor(age / MINUTE_MS) + 1) * MINUTE_MS;
      timer = setTimeout(
        () => {
          setClock(performance.now());
          schedule();
        },
        Math.ceil(next - age),
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [since]);
  const age = performance.now() - since;
  if (age >= OUTAGE_MS) return Math.floor(age / MINUTE_MS);
  if (age >= CHECKING_MS) return 'checking';
}
