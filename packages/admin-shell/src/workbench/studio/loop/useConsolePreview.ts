import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from 'react';
import { SCENE_STATUS } from '../../../prototype/scene-status.ts';

type Status = 'loading' | 'unreachable' | 'ready';

/** Wait for this frame's requested scene, including when its server has a different origin. */
export function useConsolePreview(scene: string, url?: string) {
  const ref = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>(url === '' ? 'unreachable' : 'loading');
  const [attempt, setAttempt] = useState(0);
  const failed = useCallback(() => setStatus('unreachable'), []);
  const verify = useCallback(async (iframe: HTMLIFrameElement) => {
    if (new URL(iframe.src).origin !== location.origin) return setStatus('ready');
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(iframe.src, { signal: controller.signal });
      if (!controller.signal.aborted) setStatus(response.ok ? 'ready' : 'unreachable');
    } catch {
      if (!controller.signal.aborted) setStatus('unreachable');
    }
  }, []);
  useEffect(() => {
    if (status !== 'loading') {
      request.current?.abort();
      return;
    }
    const timer = setTimeout(failed, 15_000);
    return () => clearTimeout(timer);
  }, [status, failed]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const iframe = ref.current?.querySelector('iframe');
      if (
        !iframe ||
        event.source !== iframe.contentWindow ||
        event.origin !== new URL(iframe.src).origin ||
        event.data?.type !== SCENE_STATUS ||
        event.data.key !== scene
      )
        return;
      if (event.data.status === 'missing' || event.data.status === 'failed') {
        request.current?.abort();
        failed();
      }
      if (event.data.status === 'loading') {
        request.current?.abort();
        setStatus('loading');
      }
      if (event.data.status === 'ready' && status === 'loading') void verify(iframe);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [scene, status, failed, verify]);
  const loaded = (event: SyntheticEvent) => {
    if (status !== 'loading' || !(event.target instanceof HTMLIFrameElement)) return;
    const iframe = event.target;
    try {
      const doc = iframe.contentDocument;
      // Cross-origin frames report through the checked message above. A DOM load alone says
      // nothing about success: a 200 missing-scene page must never pass this check.
      if (!doc) return;
      if (doc.URL !== iframe.src) return failed();
      // React may commit after the browser's load event. Only the runtime message can finish
      // loading; an empty initial root still has the same bounded wait as any pending scene.
    } catch {
      failed();
    }
  };
  const retry = () => {
    setAttempt((value) => value + 1);
    setStatus('loading');
  };
  return { ref, status, attempt, retry, loaded, failed };
}
