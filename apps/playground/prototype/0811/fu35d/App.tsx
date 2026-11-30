import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { type Action, act } from './store.ts';
import { buttonStyle, SaveView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU35Save({ state = 'preview' }: { state?: SavedState }) {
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
  const [replay, setReplay] = useState<{ journey: number; at: number }>();
  const dispatch = (action: Action) => {
    setStore((current) => act(current, action));
    setReplay(undefined);
  };
  const journey = replay && journeys[replay.journey];
  return (
    <div
      style={{ color: 'var(--text-body)', background: 'var(--surface-canvas)', minInlineSize: 0 }}
    >
      <SaveView
        store={store}
        onAction={dispatch}
        onReload={() => {
          setStore(seed('preview'));
          setReplay(undefined);
        }}
      />
      <aside
        aria-label={t('fu35.mock')}
        style={{ display: 'grid', gap: 'var(--space-3)', padding: 'var(--space-4)' }}
      >
        <strong>{t('fu35.mock')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          {states.map((state) => (
            <Button
              key={state}
              size="lg"
              variant="secondary"
              style={buttonStyle}
              aria-pressed={
                state === 'snapshot'
                  ? store.screen === 'snapshot'
                  : store.screen === 'save' && store.state === state
              }
              onClick={() => {
                setStore(seed(state));
                setReplay(undefined);
              }}
            >
              {t(`fu35.state.${state}`)}
            </Button>
          ))}
          {store.state !== 'unknown' && (
            <Button
              size="lg"
              variant="secondary"
              style={buttonStyle}
              onClick={() => dispatch({ type: 'sourceChanged' })}
            >
              {t('fu35.sourceChanged')}
            </Button>
          )}
          {store.state === 'saving' && (
            <>
              <Button
                size="lg"
                variant="secondary"
                style={buttonStyle}
                onClick={() => dispatch({ type: 'finish', outcome: 'ok' })}
              >
                {t('fu35.finish')}
              </Button>
              <Button
                size="lg"
                variant="secondary"
                style={buttonStyle}
                onClick={() => dispatch({ type: 'finish', outcome: 'refused' })}
              >
                {t('fu35.refuse')}
              </Button>
            </>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          {journeys.map((item, index) => (
            <Button
              key={item.key}
              size="lg"
              variant="secondary"
              style={buttonStyle}
              onClick={() => {
                setStore(seed(item.base));
                setReplay({ journey: index, at: 0 });
              }}
            >
              {t(`fu35.play.${item.key}`)}
            </Button>
          ))}
        </div>
        {replay && journey && (
          <>
            <span role="status">
              {t('fu35.progress', {
                at: new Intl.NumberFormat(locale).format(replay.at),
                total: new Intl.NumberFormat(locale).format(journey.steps.length),
              })}
            </span>
            {replay.at < journey.steps.length && (
              <Button
                size="lg"
                variant="secondary"
                style={buttonStyle}
                onClick={() => {
                  const action = journey.steps[replay.at];
                  if (action) setStore((current) => act(current, action));
                  setReplay({ ...replay, at: replay.at + 1 });
                }}
              >
                {t('fu35.next')}
              </Button>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
