// The journey's step bar, under the device and never over it (Back, where you are, Play, Next), and
// on a phone-wide studio the bar at the app's foot (Journeys, Back, the step, Next, Changes).
import { formatNumber, isRtl } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { type CSSProperties, useContext, useEffect, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { captionText } from '../../../components/styles.ts';
import { StudioPaneContext } from '../frame/layout.ts';
import { useWorkspace } from './workspace-state.tsx';

export interface WorkspacePlay {
  journey: string;
  step: number;
  total: number;
  caption: string;
  /** The app is not ready to move yet; the buttons stay but do nothing. */
  pending?: boolean;
  onStep: (step: number) => void;
}

/** How long Play shows each step before the next. */
export const PLAY_EVERY = 2500;

/**
 * Play's state belongs to one journey in one place: `context` names it (the app, the journey, the
 * device), and any switch of it stops Play, so a timer never moves another journey's steps.
 */
function useAutoPlay({ step, total, pending, onStep }: WorkspacePlay, context: string) {
  const [state, setState] = useState({ context, playing: false });
  // A switch forgets Play, so coming back to the same journey does not start it again.
  if (state.context !== context) setState({ context, playing: false });
  const playing = state.context === context && state.playing;
  const last = step >= total - 1;
  useEffect(() => {
    if (!playing || pending) return;
    if (last) {
      setState({ context, playing: false });
      return;
    }
    const timer = setTimeout(() => onStep(step + 1), PLAY_EVERY);
    return () => clearTimeout(timer);
  }, [playing, pending, last, step, onStep, context]);
  return { playing, toggle: () => setState({ context, playing: !playing && !last }) };
}

function Where({ play, named }: { play: WorkspacePlay; named: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const n = formatNumber(locale, play.step + 1);
  const total = formatNumber(locale, play.total);
  return (
    <span aria-live="polite" style={{ display: 'grid', textAlign: 'center', minInlineSize: 0 }}>
      <strong style={{ ...captionText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
        {named
          ? t('studio.workspace.stepOf', { journey: play.journey, n, total })
          : t('simple.try.step', { n, total })}
      </strong>
      <span
        style={{
          ...captionText,
          ...(named
            ? { overflowWrap: 'anywhere' }
            : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
        }}
      >
        {play.caption}
      </span>
    </span>
  );
}

const bar: CSSProperties = {
  boxSizing: 'border-box',
  display: 'grid',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-2)',
  background: 'var(--surface-panel)',
};

export function StepBar({ play, context }: { play: WorkspacePlay; context: string }) {
  const t = useT();
  const { locale } = useLocale();
  const rtl = isRtl(locale);
  const auto = useAutoPlay(play, context);
  const go = (step: number) => {
    if (!play.pending) play.onStep(step);
  };
  return (
    <section
      data-prototype-focus-group
      data-preview-player
      aria-label={t('simple.player')}
      style={{
        ...bar,
        inlineSize: '100%',
        maxInlineSize: 'calc(var(--space-6) * 24)',
        justifySelf: 'center',
        gridTemplateColumns: 'auto minmax(0, 1fr) auto auto',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <Button
        variant="secondary"
        size="sm"
        icon={rtl ? 'chevron-right' : 'chevron-left'}
        disabled={play.step === 0}
        aria-disabled={play.pending || undefined}
        onClick={() => go(play.step - 1)}
      >
        {t('simple.player.back')}
      </Button>
      <Where play={play} named />
      <IconButton
        icon={auto.playing ? 'pause' : 'play'}
        size="sm"
        label={t(auto.playing ? 'studio.workspace.pause' : 'studio.workspace.play')}
        pressed={auto.playing}
        disabled={!auto.playing && play.step >= play.total - 1}
        onClick={auto.toggle}
      />
      <Button
        variant="tonal"
        size="sm"
        iconEnd={rtl ? 'chevron-left' : 'chevron-right'}
        disabled={play.step >= play.total - 1}
        aria-disabled={play.pending || undefined}
        onClick={() => go(play.step + 1)}
      >
        {t('simple.player.next')}
      </Button>
    </section>
  );
}

/** The foot bar on a phone-wide studio: the app takes the page above it. */
export function FootBar({ play, onJourneys }: { play?: WorkspacePlay; onJourneys: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const rtl = isRtl(locale);
  const showPane = useContext(StudioPaneContext);
  const count = useWorkspace().setup.changes ?? 0;
  const go = (step: number) => {
    if (play && !play.pending) play.onStep(step);
  };
  return (
    <section
      data-prototype-focus-group
      data-workspace-foot
      data-preview-player={play ? '' : undefined}
      aria-label={t('simple.player')}
      style={{
        ...bar,
        gridTemplateColumns: 'auto auto minmax(0, 1fr) auto auto',
        padding: 'var(--space-2) var(--space-3)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        background: 'var(--surface-page)',
      }}
    >
      <IconButton
        icon="list-checks"
        variant="secondary"
        label={t('studio.workspace.journeys')}
        onClick={onJourneys}
      />
      <IconButton
        icon={rtl ? 'chevron-right' : 'chevron-left'}
        label={t('simple.player.back')}
        disabled={!play || play.step === 0}
        onClick={() => play && go(play.step - 1)}
      />
      {play ? <Where play={play} named={false} /> : <span />}
      <IconButton
        icon={rtl ? 'chevron-left' : 'chevron-right'}
        label={t('simple.player.next')}
        disabled={!play || play.step >= play.total - 1}
        onClick={() => play && go(play.step + 1)}
      />
      <Button
        variant={count ? 'primary' : 'secondary'}
        icon="message-square"
        aria-label={count ? t('studio.workspace.changes.count', { count }) : undefined}
        disabled={!showPane}
        onClick={() => showPane?.('agent')}
      >
        {count ? formatNumber(locale, count) : t('studio.workspace.changes')}
      </Button>
    </section>
  );
}
