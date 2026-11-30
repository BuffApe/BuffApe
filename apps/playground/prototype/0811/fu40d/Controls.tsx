import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { journeys } from './journeys.ts';
import { type SavedState, states } from './seeds.ts';
import type { Action, Store } from './store.ts';
import { buttonStyle, row, stack } from './View.tsx';
export type Playing = { journey: number; at: number };
type Props = {
  store: Store;
  playing: Playing | undefined;
  onSelect: (state: SavedState) => void;
  onAction: (a: Action) => void;
  onStart: (index: number) => void;
  onNext: () => void;
};

/** Review panel only; loading a sample is never a real approval action. */
export function DrawingControls(props: Props) {
  const t = useT();
  const { locale } = useLocale();
  const j = props.playing && journeys[props.playing.journey];
  return (
    <aside
      aria-label={t('fu40.mock')}
      style={{ ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}
    >
      <strong>{t('fu40.mock')}</strong>
      <div style={row}>
        {states.map((state) => (
          <Button
            key={state}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => props.onSelect(state)}
          >
            {t(`fu40.state.${state}`)}
          </Button>
        ))}
      </div>
      {props.store.status === 'retrying' && (
        <div style={row}>
          {[true, false].map((ok) => (
            <Button
              key={String(ok)}
              size="lg"
              variant="secondary"
              style={buttonStyle}
              onClick={() =>
                props.onAction({
                  type: 'result',
                  id: props.store.operation.id,
                  attempt: props.store.attempt,
                  ok,
                })
              }
            >
              {t(ok ? 'fu40.sampleOk' : 'fu40.sampleNo')}
            </Button>
          ))}
        </div>
      )}{' '}
      <div style={row}>
        {journeys.map((item, index) => (
          <Button
            key={item.key}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => props.onStart(index)}
          >
            {t(`fu40.play.${item.key}`)}
          </Button>
        ))}
      </div>
      {props.playing && j && (
        <>
          <span role="status">
            {t('fu40.progress', {
              at: new Intl.NumberFormat(locale).format(props.playing.at),
              total: new Intl.NumberFormat(locale).format(j.steps.length),
            })}
          </span>
          {props.playing.at < j.steps.length && (
            <Button size="lg" variant="secondary" style={buttonStyle} onClick={props.onNext}>
              {t('fu40.next')}
            </Button>
          )}
        </>
      )}
    </aside>
  );
}
