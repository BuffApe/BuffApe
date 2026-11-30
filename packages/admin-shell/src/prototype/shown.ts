// What the viewer shows (a scene, or a flow's step) and in which look, kept in the page's URL
// (`/prototype?scene=…&theme=…&mode=…&locale=…&scale=…`), so a reload or a shared link keeps it.
import { useEffect, useState } from 'react';
import type { Look } from './model.ts';

export interface Shown extends Look {
  scene?: string;
  flow?: string;
  /** The flow's step, from 0. */
  step: number;
}

function read(fallback: Look & { scene?: string; flow?: string }): Shown {
  const query = new URLSearchParams(globalThis.location?.search ?? '');
  const get = (name: string) => query.get(name) ?? undefined;
  return {
    theme: get('theme') ?? fallback.theme,
    mode: get('mode') ?? fallback.mode,
    locale: get('locale') ?? fallback.locale,
    scale: Number(get('scale')) || undefined,
    scene: get('scene') ?? fallback.scene,
    flow: get('flow') ?? fallback.flow,
    step: Number(get('step') ?? 0) || 0,
  };
}

function write({ step, ...shown }: Shown): void {
  const entries = Object.entries({ ...shown, ...(shown.flow ? { step } : {}) });
  const query = new URLSearchParams(
    entries.flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
  );
  globalThis.history?.replaceState(null, '', `${globalThis.location.pathname}?${query}`);
}

/** The shown state, and a setter that changes part of it. */
export function useShown(
  fallback: Look & { scene?: string; flow?: string },
): [Shown, (next: Partial<Shown>) => void] {
  const [shown, setShown] = useState(() => read(fallback));
  useEffect(() => write(shown), [shown]);
  return [shown, (next) => setShown((now) => ({ ...now, ...next }))];
}
