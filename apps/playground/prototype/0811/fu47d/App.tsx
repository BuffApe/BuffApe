import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journey, replay } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { act, type Control } from './store.ts';
import { stack, target, UnavailableView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';
export function FU47Unavailable({ state = 'setup' }: { state?: SavedState }) {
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
  const [at, setAt] = useState<number | null>(null);
  const read = (control: Control) => setStore((s) => act(s, { type: 'read', control }));
  const number = new Intl.NumberFormat(locale);
  return (
    <div style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)' }}>
      <UnavailableView store={store} onRead={read} />
      <aside aria-label={t('fu47.controls')} style={{ ...stack, padding: 'var(--space-4)' }}>
        <strong>{t('fu47.controls')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {states.map((state) => (
            <Button
              key={state}
              variant="secondary"
              size="lg"
              style={target}
              onClick={() => {
                setStore(seed(state));
                setAt(null);
              }}
            >
              {t(`fu47.state.${state}`)}
            </Button>
          ))}
          <Button
            variant="secondary"
            size="lg"
            style={target}
            onClick={() => {
              setStore(seed(journey.base));
              setAt(0);
            }}
          >
            {t('fu47.play')}
          </Button>
          {at !== null && at < journey.steps.length && (
            <Button
              variant="secondary"
              size="lg"
              style={target}
              onClick={() => {
                setStore(replay(at + 1));
                setAt(at + 1);
              }}
            >
              {t('fu47.next')}
            </Button>
          )}
        </div>
        {at !== null && (
          <span role="status">
            {t('fu47.progress', {
              at: number.format(at),
              total: number.format(journey.steps.length),
            })}
          </span>
        )}
      </aside>
    </div>
  );
}
