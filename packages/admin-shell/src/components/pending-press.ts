// A press that starts work: when the handler returns a promise, the control is pending from the
// press until that promise settles, fulfilled or rejected, and a second press meanwhile does nothing:
// not its handler, and not its default action (a form's submit).
import { useEffect, useRef, useState } from 'react';

function thenable(value: unknown): value is PromiseLike<unknown> {
  return (
    !!value &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

export function usePendingPress<E>(
  onPress: ((event: E) => unknown) | undefined,
): [boolean, ((event: E) => void) | undefined] {
  const [pending, setPending] = useState(false);
  // The ref closes the gap before the re-render: a double click in one frame starts one piece of work.
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!onPress) return [pending, undefined];
  const press = (event: E) => {
    // A press meanwhile is cancelled too, so a submit button inside a form does not submit again.
    if (busy.current) return (event as { preventDefault?: () => void }).preventDefault?.();
    const result = onPress(event);
    if (!thenable(result)) return;
    busy.current = true;
    setPending(true);
    const done = () => {
      busy.current = false;
      if (mounted.current) setPending(false);
    };
    result.then(done, done);
  };
  return [pending, press];
}
