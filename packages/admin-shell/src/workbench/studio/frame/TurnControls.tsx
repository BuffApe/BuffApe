import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, monoText } from '../../../components/styles.ts';
import { QueuedChanges } from '../marks/QueuedChanges.tsx';
import type { TurnControls } from './panelControls.ts';

export const folderButtonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;

export function RetryButtons({
  turn,
  permission,
  manualFolder,
}: {
  turn?: TurnControls;
  permission?: boolean;
  manualFolder?: boolean;
}) {
  const t = useT();
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      <Button
        size={manualFolder ? 'lg' : 'sm'}
        style={manualFolder ? folderButtonStyle : undefined}
        variant={manualFolder ? 'primary' : 'secondary'}
        icon="rotate-ccw"
        disabled={!turn?.onRetry}
        onClick={turn?.onRetry}
      >
        {t('studio.frame.turn.tryAgain')}
      </Button>
      {permission ? (
        <Button
          size={manualFolder ? 'lg' : 'sm'}
          style={manualFolder ? folderButtonStyle : undefined}
          variant={manualFolder ? 'secondary' : 'ghost'}
          disabled={!turn?.onSkip}
          onClick={turn?.onSkip}
        >
          {t(
            manualFolder
              ? 'studio.frame.lines.permission.skip'
              : 'studio.frame.turn.permission.skip',
          )}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={turn?.onAgents}>
          {t('studio.frame.page.agents')}
        </Button>
      )}
    </span>
  );
}

export function TurnFailure({
  text,
  detail,
  turn,
}: {
  text: string;
  detail?: string;
  turn?: TurnControls;
}) {
  const t = useT();
  return (
    <li>
      <Banner tone="error" icon="triangle-alert" title={t('studio.frame.turn.failureTitle')}>
        <p style={{ margin: 0 }}>{text}</p>
        <details open={turn?.detailsOpen}>
          <summary style={{ cursor: 'pointer' }}>{t('studio.frame.turn.failureDetails')}</summary>
          <pre
            translate="no"
            style={{ ...monoText, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {detail}
          </pre>
        </details>
        <RetryButtons turn={turn} />
      </Banner>
    </li>
  );
}

export function Unready({ agent, turn }: { agent: string; turn: TurnControls }) {
  const t = useT();
  return (
    <Banner tone="attention" title={t('studio.frame.turn.agentNotReady', { agent })}>
      <p style={{ margin: 0 }}>{t('studio.frame.turn.agentNotReadyWhy')}</p>
      <Button variant="secondary" size="sm" onClick={turn.onAgents}>
        {t('studio.frame.page.agents')}
      </Button>
    </Banner>
  );
}

export function QueuedLine({
  composer,
  agent,
}: {
  composer: NonNullable<TurnControls['composer']>;
  agent: string;
}) {
  const t = useT();
  if (composer.card)
    return <QueuedChanges card={composer.card} agent={agent} onUnqueue={composer.onUnqueue} />;
  return (
    <li style={{ display: 'grid', gap: 'var(--space-1)', justifyItems: 'end' }}>
      <p
        style={{
          ...bodyText,
          margin: 0,
          marginInlineStart: 'var(--space-6)',
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          border: 'var(--border-width-hairline) dashed var(--border-default)',
          borderRadius: 'var(--radius-panel)',
          overflowWrap: 'anywhere',
        }}
      >
        {composer.value}
      </p>
      <span role="status" style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
        <Icon name="clock" size="var(--icon-sm)" />
        {t('studio.frame.turn.queued')}
        <Button size="sm" variant="ghost" onClick={composer.onUnqueue}>
          {t('studio.frame.turn.unqueue')}
        </Button>
      </span>
    </li>
  );
}
