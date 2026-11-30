import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journey, replay } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { type Action, act } from './store.ts';
import { BrandSaveView, buttonStyle, stack } from './View.tsx';

const journeys = [{ ...journey, key: 'review' }];
const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' } as const;

import en from './words.en.ts';
import es from './words.es.ts';
export function FU42BrandSave({ state = 'warning' }: { state?: SavedState }) {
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
  const t = useT();
  const { locale } = useLocale();
  const [store, setStore] = useState(() => seed(initial));
  const [playing, setPlaying] = useState<{ journey: number; at: number }>();
  const dispatch = (a: Action) => {
    setStore((s) => act(s, a));
    setPlaying(undefined);
  };
  const select = (state: SavedState) => {
    setStore(seed(state));
    setPlaying(undefined);
  };
  const next = () => {
    if (!playing) return;
    const j = journeys[playing.journey];
    if (!j) return;
    setStore(replay(playing.at + 1));
    setPlaying({ ...playing, at: playing.at + 1 });
  };
  return (
    <div
      style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)', minInlineSize: 0 }}
    >
      <BrandSaveView store={store} onAction={dispatch} />
      <aside
        aria-label={t('fu42.controls')}
        style={{
          ...stack,
          padding: 'var(--space-4)',
          borderBlockStart: 'var(--border-width-panel) solid var(--border-hairline)',
        }}
      >
        <strong>{t('fu42.controls')}</strong>
        <div style={row}>
          {states.map((state) => (
            <Button
              key={state}
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => select(state)}
            >
              {t(`fu42.state.${state}`)}
            </Button>
          ))}
        </div>
        <div style={row}>
          {journeys.map((j, i) => (
            <Button
              key={j.key}
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => {
                setStore(seed(j.base));
                setPlaying({ journey: i, at: 0 });
              }}
            >
              {t('fu42.play')}
            </Button>
          ))}
        </div>
        {playing && (
          <span>{t('fu42.step', { count: new Intl.NumberFormat(locale).format(playing.at) })}</span>
        )}
        {playing && playing.at < (journeys[playing.journey]?.steps.length ?? 0) && (
          <div style={row}>
            <Button variant="secondary" size="lg" style={buttonStyle} onClick={next}>
              {t('fu42.next')}
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}
