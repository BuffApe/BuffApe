import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  type FrameAnswer,
  type FrameFailure,
  type PrototypeShow,
  watchPrototypeDocument,
} from './prototype-document.ts';
import type { PrototypePart } from './prototype-part.ts';
import { useAddressRetry, useExpiredRetry } from './prototype-retry.ts';

/** The session owns document changes; React only publishes its current navigation's answer. */
export function usePrototypeFrame(
  origin: string,
  navigation: string,
  /** Remember when the switched address stayed silent so the next navigation uses the given one. */
  onSwitch?: () => void,
  running?: boolean,
) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [retries, setRetries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry is a new attempt, so a fresh frame and nonce
  const attempt = useMemo(() => ({ origin, navigation }), [origin, navigation, retries]);
  const session = useRef<ReturnType<typeof watchPrototypeDocument>>(null);
  const [answer, answerWith] = useState<{ attempt: typeof attempt; value: FrameAnswer }>();
  useLayoutEffect(() => {
    const current = watchPrototypeDocument({
      ...attempt,
      source: () => frame.current?.contentWindow ?? null,
      publish: (value) => answerWith({ attempt, value }),
    });
    session.current = current;
    const element = frame.current;
    const error = () => current.fail();
    element?.addEventListener('error', error);
    return () => {
      element?.removeEventListener('error', error);
      current.close();
      session.current = null;
    };
  }, [attempt]);
  const current = answer?.attempt === attempt ? answer : undefined;
  const retry = useCallback(
    (switchAddress: boolean) => {
      if (switchAddress) onSwitch?.();
      setRetries((count) => count + 1);
    },
    [onSwitch],
  );
  const failure = current?.value.failure;
  useAddressRetry(
    failure,
    navigation,
    retry,
    !!onSwitch && !!failure && session.current?.timedOutSilently() === true,
  );
  useExpiredRetry(failure === 'failed' || failure === 'silent', navigation, running, retry);
  const stopped = running === false && (failure === 'failed' || failure === 'silent');
  const wasStopped = useRef(false);
  useEffect(() => {
    if (running === true && wasStopped.current) retry(false);
    wasStopped.current = stopped || (running === undefined && wasStopped.current);
  }, [retry, running, stopped]);
  return {
    frame,
    frameKey: retries,
    journeys: current?.value.journeys,
    preview: current?.value.preview,
    stepCaption: current?.value.stepCaption,
    left: current?.value.left,
    failure: stopped ? ('stopped' as const) : failure,
    cause: current?.value.cause,
    recoverable: current?.value.recoverable,
    alive: () => session.current?.alive() ?? false,
    /** Sends the choice to the running app; false when it could not, and the frame must reload. */
    show: (choice: PrototypeShow) => session.current?.show(choice) ?? false,
    fail: (status?: FrameFailure) => session.current?.fail(status),
    /** The part of the running app at (x, y) of its page: a name and a box, or undefined. */
    partAt: (x: number, y: number) =>
      session.current?.partAt(x, y) ?? Promise.resolve<PrototypePart | undefined>(undefined),
  };
}
