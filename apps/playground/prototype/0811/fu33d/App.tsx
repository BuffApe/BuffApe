import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { replyText } from './fixtures.ts';
import { journey } from './journeys.ts';
import { type State, seed, states } from './seeds.ts';
import { act } from './store.ts';
import { ReplyView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU33Replies({ state = 'headings' }: { state?: State }) {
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
      <ReplyView store={store} text={replyText(store.state, t)} />
      <aside
        aria-label={t('fu33.mock')}
        style={{ display: 'grid', gap: 'var(--space-4)', padding: 'var(--space-4)' }}
      >
        <strong>{t('fu33.mock')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          {states.map((state) => (
            <Button
              key={state}
              size="lg"
              variant="secondary"
              onClick={() => {
                setStore(seed(state));
                setAt(undefined);
              }}
            >
              {t(`fu33.state.${state}`)}
            </Button>
          ))}
        </div>
        <Button
          size="lg"
          variant="secondary"
          onClick={() => {
            setStore(seed(journey.base));
            setAt(0);
          }}
        >
          {t('fu33.play')}
        </Button>
        {at !== undefined && (
          <>
            <span role="status">
              {t('fu33.progress', {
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
                {t('fu33.next')}
              </Button>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
