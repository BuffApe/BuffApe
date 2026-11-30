import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journey, replay } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { act } from './store.ts';
import { OrientationView, row, stack, target } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';
export function FU49Orientation({ state = 'portrait' }: { state?: SavedState }) {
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
  const number = new Intl.NumberFormat(locale);
  const [store, setStore] = useState(() => seed(initial));
  const [at, setAt] = useState<number | null>(null);
  return (
    <div style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)' }}>
      <OrientationView
        store={store}
        onAction={(action) => {
          setStore((s) => act(s, action));
          setAt(null);
        }}
      />
      <aside style={{ ...stack, padding: 'var(--space-4)' }} aria-label={t('fu49.controls')}>
        <strong>{t('fu49.controls')}</strong>
        <div style={row}>
          {states.map((state) => (
            <Button
              key={state}
              size="lg"
              variant="secondary"
              style={target}
              onClick={() => {
                setStore(seed(state));
                setAt(null);
              }}
            >
              {t(`fu49.state.${state}`)}
            </Button>
          ))}
          <Button
            size="lg"
            variant="secondary"
            style={target}
            onClick={() => {
              setStore(seed(journey.base));
              setAt(0);
            }}
          >
            {t('fu49.play')}
          </Button>
          {at !== null && at < journey.steps.length && (
            <Button
              size="lg"
              variant="secondary"
              style={target}
              onClick={() => {
                setStore(replay(at + 1));
                setAt(at + 1);
              }}
            >
              {t('fu49.next')}
            </Button>
          )}
        </div>
        {at !== null && (
          <span role="status">
            {t('fu49.progress', {
              at: number.format(at),
              total: number.format(journey.steps.length),
            })}
          </span>
        )}
      </aside>
    </div>
  );
}
