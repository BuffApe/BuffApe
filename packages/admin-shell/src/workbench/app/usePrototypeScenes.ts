import type { PrototypeSceneMetadata, PrototypeScenesReply } from '@buffcore/contracts/workbench';
import { useEffect, useState } from 'react';

/** Mount and Retry are the only reads; a state poll cannot invalidate this answer. */
export function usePrototypeScenes(read?: (signal?: AbortSignal) => Promise<PrototypeScenesReply>) {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<{
    scenes: PrototypeSceneMetadata[];
    pending: boolean;
    failure?: 'timeout' | 'failed' | 'refused';
  }>({ scenes: [], pending: !!read });
  useEffect(() => {
    void attempt; // A person's Retry explicitly requests a new answer.
    if (!read) {
      setSource({ scenes: [], pending: false });
      return;
    }
    const controller = new AbortController();
    setSource((current) => ({ ...current, pending: true, failure: undefined }));
    void read(controller.signal)
      .catch((): PrototypeScenesReply => ({ ok: false, reason: 'failed' }))
      .then((reply) => {
        if (controller.signal.aborted) return;
        setSource((current) => ({
          scenes: reply.ok ? reply.scenes : reply.reason === 'none' ? [] : current.scenes,
          pending: false,
          failure: !reply.ok && reply.reason !== 'none' ? reply.reason : undefined,
        }));
      });
    return () => controller.abort();
  }, [read, attempt]);
  return { ...source, retry: () => setAttempt((value) => value + 1) };
}
