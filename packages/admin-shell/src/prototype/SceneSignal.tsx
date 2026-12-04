import { SCENE_LOOK_ATTR, SCENE_LOOK_REUSABLE } from '@buffcore/contracts/prototype';
import { useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { SCENE_STATUS } from './scene-status.ts';

type Status = 'ready' | 'loading' | 'failed' | 'missing';
const report = (sceneKey: string, status: Status) =>
  window.parent.postMessage({ type: SCENE_STATUS, key: sceneKey, status }, '*');

/** Runtime-only signals have no DOM and never change a scene's props. */
export function SceneSignal({ sceneKey, status }: { sceneKey: string; status: Status }) {
  const active = useRef(false);
  const sent = useRef(false);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [visibleCommit, reveal] = useReducer((commit: number) => commit + 1, 0);
  useLayoutEffect(() => {
    active.current = true;
    // Suspense restarts layout effects on reveal. Re-arm the passive task for that commit.
    if (status === 'ready' && window.parent !== window) reveal();
    return () => {
      active.current = false;
      clearTimeout(pending.current);
      if (sent.current) {
        sent.current = false;
        report(sceneKey, 'loading');
      }
    };
  }, [sceneKey, status]);
  useEffect(() => {
    void visibleCommit;
    if (window.parent === window || !active.current) return;
    if (status !== 'ready') return report(sceneKey, status);
    // Timers run in hidden frames too; a layout error or unmount cancels success first.
    const task = setTimeout(() => {
      if (!active.current) return;
      pending.current = undefined;
      sent.current = true;
      report(sceneKey, 'ready');
    }, 0);
    pending.current = task;
    return () => clearTimeout(task);
  }, [sceneKey, status, visibleCommit]);
  return null;
}

/** This sibling commits only when the view's Suspense/error boundary commits its content. */
export function ReadySignal({ sceneKey, search }: { sceneKey: string; search: string }) {
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute(SCENE_LOOK_ATTR, search);
    // Any view can move in place: the snapshot checks each scene against a fresh load.
    html.setAttribute(SCENE_LOOK_REUSABLE, '');
    return () => {
      html.removeAttribute(SCENE_LOOK_ATTR);
      html.removeAttribute(SCENE_LOOK_REUSABLE);
    };
  }, [search]);
  return <SceneSignal sceneKey={sceneKey} status="ready" />;
}
