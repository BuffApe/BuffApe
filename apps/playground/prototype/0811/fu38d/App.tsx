import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { DrawingControls, type Playing } from './Controls.tsx';
import { journeys, replay } from './journeys.ts';
import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
import { PreviewView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU38Preview({ state = 'missing' }: { state?: SavedState }) {
  const { locale } = useLocale();
  const translator = useMemo(
    () => createI18n({ catalogs: [{ en, es }], locale, pseudo: true }),
    [locale],
  );
  return (
    <I18nProvider translator={translator}>
      <Drawing key={state} initial={state} />
    </I18nProvider>
  );
}

function Drawing({ initial }: { initial: SavedState }) {
  const [store, setStore] = useState(() => seed(initial));
  const [playing, setPlaying] = useState<Playing>();
  const dispatch = (a: Action) => {
    setStore((s) => act(s, a));
    setPlaying(undefined);
  };
  const select = (state: SavedState) => {
    setStore(seed(state));
    setPlaying(undefined);
  };
  const start = (index: number) => {
    const journey = journeys[index];
    if (!journey) return;
    setStore(seed(journey.base));
    setPlaying({ journey: index, at: 0 });
  };
  const next = () => {
    const journey = playing && journeys[playing.journey];
    if (!playing || !journey) return;
    setStore(replay(journey, playing.at + 1));
    setPlaying({ ...playing, at: playing.at + 1 });
  };
  return (
    <div
      style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)', minInlineSize: 0 }}
    >
      <PreviewView store={store} onAction={dispatch} />
      <DrawingControls
        store={store}
        playing={playing}
        onAction={dispatch}
        onSelect={select}
        onStart={start}
        onNext={next}
      />
    </div>
  );
}
