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
  onAction: (action: Action) => void;
  onStart: (index: number) => void;
  onNext: () => void;
};

/** Review controls live outside the proposed product view. */
export function DrawingControls(props: Props) {
  const t = useT();
  return (
    <aside
      aria-label={t('fu38.mock')}
      style={{ ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}
    >
      <strong>{t('fu38.mock')}</strong>
      <div style={row}>
        {states.map((state) => (
          <Button
            key={state}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => props.onSelect(state)}
          >
            {t(`fu38.state.${state}`)}
          </Button>
        ))}
      </div>
      {props.store.console.kind === 'loading' && (
        <div style={row}>
          {[true, false].map((ok) => (
            <Button
              key={String(ok)}
              size="lg"
              variant="secondary"
              style={buttonStyle}
              onClick={() => props.onAction({ type: 'result', ok })}
            >
              {t(ok ? 'fu38.finish' : 'fu38.fail')}
            </Button>
          ))}
        </div>
      )}
      <JourneyControls playing={props.playing} onStart={props.onStart} onNext={props.onNext} />
    </aside>
  );
}

function JourneyControls({
  playing,
  onStart,
  onNext,
}: Pick<Props, 'playing' | 'onStart' | 'onNext'>) {
  const t = useT();
  const { locale } = useLocale();
  const journey = playing && journeys[playing.journey];
  return (
    <>
      <div style={row}>
        {journeys.map((item, index) => (
          <Button
            key={item.key}
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => onStart(index)}
          >
            {t(`fu38.play.${item.key}`)}
          </Button>
        ))}
      </div>
      {playing && journey && (
        <>
          <span role="status">
            {t('fu38.progress', {
              at: new Intl.NumberFormat(locale).format(playing.at),
              total: new Intl.NumberFormat(locale).format(journey.steps.length),
            })}
          </span>
          {playing.at < journey.steps.length && (
            <Button size="lg" variant="secondary" style={buttonStyle} onClick={onNext}>
              {t('fu38.next')}
            </Button>
          )}
        </>
      )}
    </>
  );
}
