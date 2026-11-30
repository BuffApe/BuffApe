import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { details } from './fixtures.ts';
import { journey } from './journeys.ts';
import { type State, seed, states } from './seeds.ts';
import { act } from './store.ts';
import { DetailsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU34Details({ state = 'complete' }: { state?: State }) {
  const { locale } = useLocale();
  const translator = useMemo(
    () => createI18n({ catalogs: [studioCatalog, { en, es }], locale, pseudo: true }),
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
  const [at, setAt] = useState<number>();
  return (
    <div
      style={{ minInlineSize: 0, color: 'var(--text-body)', background: 'var(--surface-canvas)' }}
    >
      <DetailsView
        store={store}
        saved={details(store.state, t)}
        onAction={(action) => {
          setStore(act(store, action));
          setAt(undefined);
        }}
      />
      <aside
        aria-label={t('fu34.mock')}
        style={{ display: 'grid', gap: 'var(--space-3)', padding: 'var(--space-4)' }}
      >
        <strong>{t('fu34.mock')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          {states.map((state) => (
            <Button
              key={state}
              size="lg"
              variant="secondary"
              aria-pressed={store.state === state}
              style={{
                whiteSpace: 'normal',
                height: 'auto',
                minBlockSize: 'var(--control-lg)',
                maxInlineSize: '100%',
                paddingBlock: 'var(--space-2)',
              }}
              onClick={() => {
                setStore(seed(state));
                setAt(undefined);
              }}
            >
              {t(`fu34.state.${state}`)}
            </Button>
          ))}
        </div>
        <Button
          size="lg"
          variant="secondary"
          style={{
            whiteSpace: 'normal',
            height: 'auto',
            minBlockSize: 'var(--control-lg)',
            paddingBlock: 'var(--space-2)',
          }}
          onClick={() => {
            setStore(seed(journey.base));
            setAt(0);
          }}
        >
          {t('fu34.play')}
        </Button>
        {at !== undefined && (
          <>
            <span role="status">
              {t('fu34.progress', {
                at: new Intl.NumberFormat(locale).format(at),
                total: new Intl.NumberFormat(locale).format(journey.steps.length),
              })}
            </span>
            {at < journey.steps.length && (
              <Button
                size="lg"
                onClick={() => {
                  const action = journey.steps[at];
                  if (action) setStore(act(store, action));
                  setAt(at + 1);
                }}
              >
                {t('fu34.next')}
              </Button>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
