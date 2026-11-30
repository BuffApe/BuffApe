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
      aria-label={t('fu39.mock')}
      style={{ ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}
    >
      <strong>{t('fu39.mock')}</strong>
      <div style={row}>
        {states.map((state) => (
          <Button
            key={state}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => props.onSelect(state)}
          >
            {t(`fu39.state.${state}`)}
          </Button>
        ))}
      </div>
      {props.store.selected && (
        <Button
          size="lg"
          variant="secondary"
          style={buttonStyle}
          onClick={() => props.onAction({ type: 'sample-ready' })}
        >
          {t('fu39.sampleReady')}
        </Button>
      )}
      <div style={row}>
        {journeys.map((item, index) => (
          <Button
            key={item.key}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => props.onStart(index)}
          >
            {t(`fu39.play.${item.key}`)}
          </Button>
        ))}
      </div>
      {props.playing && j && (
        <>
          <span role="status">
            {t('fu39.progress', {
              at: new Intl.NumberFormat(locale).format(props.playing.at),
              total: new Intl.NumberFormat(locale).format(j.steps.length),
            })}
          </span>
          {props.playing.at < j.steps.length && (
            <Button size="lg" variant="secondary" style={buttonStyle} onClick={props.onNext}>
              {t('fu39.next')}
            </Button>
          )}
        </>
      )}
    </aside>
  );
}
