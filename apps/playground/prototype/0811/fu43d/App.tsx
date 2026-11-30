import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys, replay } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { type Action, act } from './store.ts';
import { AgentSetupView, buttonStyle, row, stack } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU43AgentSetup({ state = 'missing' }: { state?: SavedState }) {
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
    setStore(replay(playing.journey, playing.at + 1));
    setPlaying({ ...playing, at: playing.at + 1 });
  };
  return (
    <div
      style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)', minInlineSize: 0 }}
    >
      <AgentSetupView store={store} onAction={dispatch} />
      <aside
        aria-label={t('fu43.controls')}
        style={{
          ...stack,
          padding: 'var(--space-4)',
          borderBlockStart: 'var(--border-width-panel) solid var(--border-hairline)',
        }}
      >
        <strong>{t('fu43.controls')}</strong>
        <div style={row}>
          {states.map((state) => (
            <Button
              key={state}
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => select(state)}
            >
              {t(`fu43.state.${state}`)}
            </Button>
          ))}
        </div>
        {store.check === 'pending' && (
          <div style={row}>
            {[true, false].map((ready) => (
              <Button
                key={String(ready)}
                variant="secondary"
                size="lg"
                style={buttonStyle}
                onClick={() => dispatch({ type: 'result', ready })}
              >
                {t(ready ? 'fu43.success' : 'fu43.failure')}
              </Button>
            ))}
          </div>
        )}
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
              {t(`fu43.play.${j.key}`)}
            </Button>
          ))}
        </div>
        {playing && (
          <span>{t('fu43.step', { count: new Intl.NumberFormat(locale).format(playing.at) })}</span>
        )}
        {playing && playing.at < (journeys[playing.journey]?.steps.length ?? 0) && (
          <div style={row}>
            <Button variant="secondary" size="lg" style={buttonStyle} onClick={next}>
              {t('fu43.next')}
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}
