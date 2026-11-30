import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioActions } from './actions.ts';
import { type SnapshotRead, type SnapshotRequest, snapshotMatches } from './prototype-snapshot.ts';
import { usePolling } from './usePolling.ts';
import { useReadAge } from './useReadAge.ts';

// Git can be slow to read a checkout on a busy machine: until this change has had one answer, a
// read that is still going is kept waiting (the panel says Checking after 10 s) to the three-minute
// limit; a refused or rejected read still says so at once. Later reads keep the usual 10 s.
export const FIRST_READ_MS = 3 * 60_000;
const READ_MS = 10_000;

type Selection = { change: string; own: boolean; at: number };

/** `own` false: the route serves only the seat's own person, so this viewer never asks it. */
export function usePrototypeSnapshot(
  actions: Pick<StudioActions, 'snapshot'>,
  poll: unknown,
  change: string,
  own = true,
  every?: number,
) {
  const selection = useRef<Selection>({ change, own, at: performance.now() });
  const [read, setRead] = useState<{
    scope: Selection;
    at: number;
    answer?: SnapshotRead;
  }>();
  const [pending, setPending] = useState<Selection>();
  // The change whose snapshot read has failed at least once: with no answer yet, it was never reached.
  const [failed, setFailed] = useState<Selection>();
  const door: Pick<StudioActions, 'snapshot'> = own ? actions : {};
  const latest = useRef(door);
  latest.current = door;
  const sequence = useRef(0);
  const locked = useRef(false);
  const mounted = useRef(true);
  const checking = useRef(false);
  const heard = useRef<Selection>(undefined);
  if (selection.current.change !== change || selection.current.own !== own) {
    selection.current = { change, own, at: performance.now() };
    sequence.current++;
    locked.current = false;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const newest = useRef<Promise<SnapshotRead | undefined> | undefined>(undefined);
  const request = useCallback(
    (
      body:
        | Omit<Extract<SnapshotRequest, { action: 'start' }>, 'change'>
        | { action: 'read' | 'stop' },
      signal?: AbortSignal,
      replaced?: Promise<undefined>,
    ) => {
      const number = ++sequence.current;
      const scope = selection.current;
      const previous = newest.current;
      const run = (async (): Promise<SnapshotRead | undefined> => {
        await previous;
        if (!mounted.current || signal?.aborted || scope !== selection.current) return;
        const snapshot = latest.current.snapshot;
        const input = { ...body, change: scope.change } as SnapshotRequest;
        const result = await (signal ? snapshot?.(input, signal) : snapshot?.(input))?.catch(
          () => undefined,
        );
        if (!mounted.current || signal?.aborted || scope !== selection.current) return;
        if (number !== sequence.current) return;
        if (!result || ('source' in result ? result.source.change : result.change) !== scope.change)
          return;
        heard.current = scope;
        setRead({ scope, at: performance.now(), answer: result });
        return result;
      })();
      // The caller still tracks the real read. Its successor can skip it on return, after all earlier work.
      newest.current = replaced ? Promise.race([run, replaced.then(() => previous)]) : run;
      return run;
    },
    [],
  );
  const scoped = read?.scope === selection.current ? read : undefined;
  const age = useReadAge(scoped?.at ?? selection.current.at);
  // After the long limit the held answer is cleared, not only hidden; its age goes on.
  useEffect(() => {
    if (typeof age === 'number')
      setRead((held) => (held?.answer ? { ...held, answer: undefined } : held));
  }, [age]);
  const answer = scoped?.answer;
  const current = answer && 'source' in answer ? answer : undefined;
  // A first read that failed says so at once; Loading is only while it is in flight.
  const unreached = !!door.snapshot && !scoped && failed === selection.current;
  const readStatus = useCallback(
    async (signal: AbortSignal, replaced: Promise<undefined>) => {
      const reading = request({ action: 'read' }, signal, replaced);
      const number = sequence.current;
      const result = await reading;
      if (
        number === sequence.current &&
        (!result || result.status === 'unavailable') &&
        latest.current.snapshot &&
        !signal.aborted
      )
        throw new Error('Snapshot read failed');
      return result;
    },
    [request],
  );
  const refresh = usePolling(
    readStatus,
    every ?? (current?.status === 'running' ? 1000 : 5000),
    () => setFailed(selection.current),
    JSON.stringify([change, own]),
    () => (heard.current === selection.current ? READ_MS : FIRST_READ_MS),
  );
  const revision = JSON.stringify(poll);
  useEffect(() => {
    void revision;
    void change;
    // Changed facts during a recheck need one fresh answer after the pending read.
    if (checking.current) {
      sequence.current++;
      setRead({ scope: selection.current, at: performance.now() });
      void refresh();
    }
  }, [revision, refresh, change]);
  const start = async () => {
    if (locked.current || !current || current.source.dirty) return;
    if (current.status === 'running') return;
    locked.current = true;
    const scope = selection.current;
    setPending(scope);
    try {
      await request({ action: 'start', source: current.source });
    } finally {
      if (scope === selection.current) {
        locked.current = false;
        if (mounted.current) setPending(undefined);
      }
    }
  };
  const stop = async () => {
    await request({ action: 'stop' });
  };
  const check = async () => {
    checking.current = true;
    try {
      const answer = await refresh();
      return snapshotMatches(answer && 'source' in answer ? answer : undefined);
    } finally {
      checking.current = false;
    }
  };
  return {
    reply: current,
    loading: !!door.snapshot && !answer && !unreached && typeof age !== 'number',
    checking: !!door.snapshot && age === 'checking' && !unreached,
    silent: door.snapshot && typeof age === 'number' ? age : undefined,
    empty: answer?.status === 'empty',
    failure: answer?.status === 'unavailable' ? answer.reason : undefined,
    pending: pending === selection.current,
    start,
    stop,
    check,
  };
}
