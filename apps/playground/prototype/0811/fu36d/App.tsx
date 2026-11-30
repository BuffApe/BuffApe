import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { type Dispatch, type SetStateAction, useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys, play } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { type Action, act, type Store } from './store.ts';
import { buttonStyle, LevelsView, stack } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU36Levels({ state = 'guide' }: { state?: SavedState }) {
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
  const [store, setStore] = useState(() => seed(initial));
  const [replay, setReplay] = useState<Replay>();
  const dispatch = (action: Action) => {
    setStore((current) => act(current, action));
    setReplay(undefined);
  };
  return (
    <div
      style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)', minInlineSize: 0 }}
    >
      <LevelsView store={store} onAction={dispatch} />
      <aside
        aria-label={t('fu36.mock')}
        style={{ ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}
      >
        <strong>{t('fu36.mock')}</strong>
        <SavedControls
          store={store}
          onSelect={(state) => {
            setStore(seed(state));
            setReplay(undefined);
          }}
          onAction={dispatch}
        />
        <JourneyControls replay={replay} setReplay={setReplay} setStore={setStore} />
      </aside>
    </div>
  );
}

function SavedControls({
  store,
  onSelect,
  onAction,
}: {
  store: Store;
  onSelect: (state: SavedState) => void;
  onAction: (action: Action) => void;
}) {
  const t = useT();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
      {states.map((state) => (
        <Button
          key={state}
          variant="secondary"
          size="lg"
          style={buttonStyle}
          onClick={() => onSelect(state)}
        >
          {t(`fu36.state.${state}`)}
        </Button>
      ))}
      {store.status === 'pending' &&
        ([true, false] as const).map((ok) => (
          <Button
            key={String(ok)}
            variant="secondary"
            size="lg"
            style={buttonStyle}
            onClick={() => onAction({ type: 'finish', operation: store.operation, ok })}
          >
            {t(ok ? 'fu36.finish' : 'fu36.refuse')}
          </Button>
        ))}
    </div>
  );
}

type Replay = { journey: number; at: number } | undefined;
function JourneyControls({
  replay,
  setReplay,
  setStore,
}: {
  replay: Replay;
  setReplay: Dispatch<SetStateAction<Replay>>;
  setStore: Dispatch<SetStateAction<Store>>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const journey = replay && journeys[replay.journey];
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        {journeys.map((item, index) => (
          <Button
            key={item.key}
            variant="secondary"
            size="lg"
            style={buttonStyle}
            onClick={() => {
              setStore(seed(item.base));
              setReplay({ journey: index, at: 0 });
            }}
          >
            {t(`fu36.play.${item.key}`)}
          </Button>
        ))}
      </div>
      {replay && journey && (
        <>
          <span role="status">
            {t('fu36.progress', {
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
                const step = journey.steps[replay.at];
                if (step) setStore((current) => play(current, step));
                setReplay({ ...replay, at: replay.at + 1 });
              }}
            >
              {t('fu36.next')}
            </Button>
          )}
        </>
      )}
    </>
  );
}
