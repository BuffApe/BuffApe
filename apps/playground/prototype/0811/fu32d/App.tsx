import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys } from './journeys.ts';
import { type State, seed, states } from './seeds.ts';
import { type Action, act } from './store.ts';
import { QuestionsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU32Questions({ state = 'choice' }: { state?: State }) {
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
  const [replay, setReplay] = useState<{ steps: Action[]; at: number }>();
  const send = (action: Action) => setStore((current) => act(current, action));
  const choose = (id: string) => {
    const next = act(store, { type: 'choose', id });
    if (next === store) return;
    setStore(next);
    const requestId = next.requests.at(-1)?.id;
    // One deterministic fixture response; no provider, permissions or persistence.
    if (requestId) queueMicrotask(() => send({ type: 'settle', requestId, ok: true }));
  };
  return (
    <div
      style={{ minInlineSize: 0, color: 'var(--text-body)', background: 'var(--surface-canvas)' }}
    >
      <QuestionsView
        store={store}
        onChoose={choose}
        onAnswer={(id) => send({ type: 'answer', id })}
        onDraft={(value) => send({ type: 'draft', value })}
      />
      <aside
        aria-label={t('fu32.mock')}
        style={{ display: 'grid', gap: 'var(--space-4)', padding: 'var(--space-5)' }}
      >
        <strong>{t('fu32.mock')}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          {states.map((state) => (
            <Button
              key={state}
              size="lg"
              variant="secondary"
              onClick={() => {
                setStore(seed(state));
                setReplay(undefined);
              }}
            >
              {t(`fu32.state.${state}`)}
            </Button>
          ))}
        </div>
        {Object.entries(journeys).map(([key, journey]) => (
          <Button
            key={key}
            size="lg"
            variant="secondary"
            onClick={() => {
              setStore(seed(journey.base));
              setReplay({ steps: journey.steps, at: 0 });
            }}
          >
            {t(`fu32.journey.${key}`)}
          </Button>
        ))}
        {replay && replay.at < replay.steps.length && (
          <Button
            size="lg"
            onClick={() => {
              const action = replay.steps[replay.at];
              if (action) send(action);
              setReplay({ ...replay, at: replay.at + 1 });
            }}
          >
            {t('fu32.next')}
          </Button>
        )}
        <span>
          {t('fu32.count', { count: new Intl.NumberFormat(locale).format(store.requests.length) })}
        </span>
      </aside>
    </div>
  );
}
