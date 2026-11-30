import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale, useT } from '@buffcore/i18n/react';
import { type Dispatch, type SetStateAction, useMemo, useState } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys, play } from './journeys.ts';
import { failedScenes, type SavedState, seed, states } from './seeds.ts';
import { type Action, act, type Store } from './store.ts';
import { buttonStyle, row, SnapshotView, stack } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

export function FU37Snapshot({ state = 'idle' }: { state?: SavedState }) {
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
  const [replay, setReplay] = useState<{ journey: number; at: number }>();
  const dispatch = (a: Action) => {
    setStore((s) => act(s, a));
    setReplay(undefined);
  };
  return (
    <div
      style={{ background: 'var(--surface-canvas)', color: 'var(--text-body)', minInlineSize: 0 }}
    >
      <SnapshotView store={store} onAction={dispatch} />
      <aside
        aria-label={t('fu37.mock')}
        style={{ ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}
      >
        <strong>{t('fu37.mock')}</strong>
        <SavedControls
          onSelect={(state) => {
            setStore(seed(state));
            setReplay(undefined);
          }}
        />
        <SampleControls store={store} onAction={dispatch} />
        <JourneyControls replay={replay} setReplay={setReplay} setStore={setStore} />
      </aside>
    </div>
  );
}

function SavedControls({ onSelect }: { onSelect: (state: SavedState) => void }) {
  const t = useT();
  return (
    <div style={row}>
      {states.map((state) => (
        <Button
          key={state}
          size="lg"
          variant="secondary"
          style={buttonStyle}
          onClick={() => {
            onSelect(state);
          }}
        >
          {t(`fu37.state.${state}`)}
        </Button>
      ))}
    </div>
  );
}
function SampleControls({ store, onAction }: { store: Store; onAction: (a: Action) => void }) {
  const t = useT();
  return (
    <div style={row}>
      {!store.servers && (
        <Button
          size="lg"
          variant="secondary"
          style={buttonStyle}
          onClick={() => onAction({ type: 'servers', ready: true })}
        >
          {t('fu37.servers')}
        </Button>
      )}
      <Button
        size="lg"
        variant="secondary"
        style={buttonStyle}
        onClick={() => onAction({ type: 'edit' })}
      >
        {t('fu37.edit')}
      </Button>
      {store.status === 'running' &&
        [true, false].map((ok) => (
          <Button
            key={String(ok)}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() =>
              onAction({
                type: 'finish',
                operation: store.operation,
                failedScenes: ok ? [] : failedScenes,
              })
            }
          >
            {t(ok ? 'fu37.finish' : 'fu37.fail')}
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
      <div style={row}>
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
            {t(`fu37.play.${item.key}`)}
          </Button>
        ))}
      </div>
      {replay && journey && (
        <>
          <span role="status">
            {t('fu37.progress', {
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
                if (step) setStore((s) => play(s, step));
                setReplay({ ...replay, at: replay.at + 1 });
              }}
            >
              {t('fu37.next')}
            </Button>
          )}
        </>
      )}
    </>
  );
}
