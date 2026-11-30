import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { PHONE_BELOW, useNarrow } from '../../../use-narrow.ts';
import { LeftOut } from './PrototypeLeftOut.tsx';
import { homeButton, homeLine, homeStack, OpenPrototypeApp } from './PrototypeUnavailable.tsx';
import type { Left, PlayableJourney } from './prototype-bridge.ts';

/** App, Play row and review slot are separate props for a host's milestone panel. */
export function PrototypeAppView({
  title,
  app,
  ready,
  href,
  journeys,
  left,
  onPlay,
  onSignInHelp,
  reviewPanel,
}: {
  title: string;
  app: ReactNode;
  ready: boolean;
  href?: string;
  journeys: readonly PlayableJourney[];
  left?: readonly Left[];
  onPlay: (key: string) => void;
  onSignInHelp?: () => void;
  reviewPanel?: ReactNode;
}) {
  const t = useT();
  const narrow = useNarrow(PHONE_BELOW);
  // Desktop chrome and each Play control have bounded height, regardless of font width.
  // Phones wrap the full labels; desktop truncation retains the full name and hover title.
  const button = narrow
    ? homeButton
    : { ...homeButton, blockSize: 'var(--control-lg)', minInlineSize: 0 };
  return (
    <>
      <section data-section="app" style={homeStack}>
        <div
          data-prototype-header
          style={{
            display: narrow ? 'flex' : 'grid',
            flexWrap: 'wrap',
            gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 2fr) minmax(0, 2fr)',
            gap: 'var(--space-2)',
            alignItems: 'center',
          }}
        >
          <strong
            title={title}
            style={narrow ? { flex: '1 1 auto', overflowWrap: 'anywhere' } : homeLine}
          >
            {title}
          </strong>
          <Badge tone="neutral">
            <span title={t('studio.prototype.sample')} style={narrow ? undefined : homeLine}>
              {t('studio.prototype.sample')}
            </span>
          </Badge>
          {ready && href && <OpenPrototypeApp href={href} compact={!narrow} />}
          {ready && onSignInHelp && (
            <Button size="sm" variant="ghost" style={button} onClick={onSignInHelp}>
              <span title={t('studio.prototype.signInHelp')} style={narrow ? undefined : homeLine}>
                {t('studio.prototype.signInHelp')}
              </span>
            </Button>
          )}
        </div>
        {app}
      </section>
      {ready && (
        <section
          data-section="journeys"
          style={homeStack}
          aria-label={t('studio.prototype.journeys')}
        >
          <strong title={t('studio.prototype.journeys')}>{t('studio.prototype.journeys')}</strong>
          {journeys.length ? (
            <div
              data-prototype-play-row
              style={{
                display: 'grid',
                gridTemplateColumns: narrow
                  ? 'minmax(0, 1fr)'
                  : `repeat(${Math.min(journeys.length, 3)}, minmax(0, 1fr))`,
                gap: 'var(--space-2)',
              }}
            >
              {journeys.map((journey) => (
                <Button
                  key={journey.key}
                  size="lg"
                  style={button}
                  variant="secondary"
                  onClick={() => onPlay(journey.key)}
                >
                  <span
                    title={t('studio.prototype.play', { title: journey.title })}
                    style={narrow ? undefined : homeLine}
                  >
                    {t('studio.prototype.play', { title: journey.title })}
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0 }}>{t('studio.prototype.none')}</p>
          )}
          <LeftOut left={left} />
        </section>
      )}
      {reviewPanel}
    </>
  );
}
