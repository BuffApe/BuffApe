import { useEffect, useState } from 'react';
import type { JourneyDef } from '../studio/loop/types.ts';
import type { PrototypeUi } from './prototype.ts';
import { addressedScene } from './scene-address.ts';

/** Playback belongs to the container; any other canvas choice stops it. */
export function usePrototypeUi(
  journeys: readonly JourneyDef[],
  journey?: string,
  version?: number,
) {
  const [ui, setUi] = useState<PrototypeUi>({ journey, version });
  const chosen = journeys.find((j) => j.id === ui.journey) ?? journeys[0];
  const last = Math.max(0, (chosen?.steps.length ?? 0) - 1);
  useEffect(() => {
    if (!ui.playing) return;
    const timer = setInterval(() => {
      setUi((current) => {
        const step = Math.min(last, (current.step ?? 0) + 1);
        return { ...current, step, playing: step < last };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [ui.playing, last]);
  // A reply's scene link opens its scene once, then the address is the page again.
  useEffect(() => {
    const take = () => {
      const screen = addressedScene(window.location.hash);
      if (!screen) return;
      setUi((current) => ({ ...current, screen, playing: false }));
      window.history.replaceState(null, '', '#/prototype');
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);
  const update = (patch: Partial<PrototypeUi>) =>
    setUi((current) => ({ ...current, ...patch, playing: false }));
  const player = (action: 'play' | 'next' | 'start') => {
    setUi((current) => ({
      ...current,
      playing: action === 'play' && !current.playing && (current.step ?? 0) < last,
      step:
        action === 'start' ? 0 : Math.min(last, (current.step ?? 0) + (action === 'next' ? 1 : 0)),
    }));
  };
  return { ui, update, player };
}
