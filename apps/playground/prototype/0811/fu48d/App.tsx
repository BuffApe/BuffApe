import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journey, replay } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, type State } from './store.ts';
import { target } from './Tabs.tsx';
import { stack, TargetsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';
export function FU48Targets({ state = 'default' }: { state?: State }) {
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
function Drawing({ initial }: { initial: State }) {
  const t = useT();
  const { locale } = useLocale();
  const [store, setStore] = useState(() => seed(initial));
  const [at, setAt] = useState<number | null>(null);
  const number = new Intl.NumberFormat(locale);
  return (
    <div style={{ color: 'var(--text-body)', background: 'var(--surface-canvas)' }}>
      <TargetsView store={store} dispatch={(action) => setStore((s) => act(s, action))} />
      <aside aria-label={t('fu48.controls')} style={{ ...stack, padding: 'var(--space-4)' }}>
        <strong>{t('fu48.controls')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {states.map((state) => (
            <Button
              key={state}
              style={target}
              size="lg"
              variant="secondary"
              onClick={() => {
                setStore(seed(state));
                setAt(null);
              }}
            >
              {t(`fu48.state.${state}`)}
            </Button>
          ))}
          <Button
            style={target}
            size="lg"
            variant="secondary"
            onClick={() => {
              setStore(seed(journey.base));
              setAt(0);
            }}
          >
            {t('fu48.play')}
          </Button>
          {at !== null && at < journey.steps.length && (
            <Button
              style={target}
              size="lg"
              variant="secondary"
              onClick={() => {
                setStore(replay(at + 1));
                setAt(at + 1);
              }}
            >
              {t('fu48.next')}
            </Button>
          )}
        </div>
        {at !== null && (
          <span role="status">
            {t('fu48.progress', {
              at: number.format(at),
              total: number.format(journey.steps.length),
            })}
          </span>
        )}
      </aside>
    </div>
  );
}
