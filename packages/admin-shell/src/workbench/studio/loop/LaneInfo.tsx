// What the lane picked is: Main (what is merged, nothing a draft), or a change on top of Main, and
// whether Main has moved past it, with Catch up.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { row } from './parts.tsx';
import type { Lane, ProtoSample } from './types.ts';

function MovedFiles({ moved }: { moved: NonNullable<Lane['behind']> }) {
  return (
    <ul
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-1)',
      }}
    >
      {moved.map((m) => (
        <li key={m.id} style={{ ...bodyText, display: 'flex', gap: 'var(--space-3)' }}>
          <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
            {m.id}
          </span>
          {m.what}
        </li>
      ))}
    </ul>
  );
}

function Drift({
  lane,
  onAction,
  onCatchUp,
}: { lane: Lane; onCatchUp?: () => void } & { onAction?: (action: string) => void }) {
  const t = useT();
  const moved = lane.behind ?? [];
  if (moved.length === 0) {
    return (
      <p style={{ ...captionText, margin: 0, display: 'flex', gap: 'var(--space-2)' }}>
        <Icon name="check" size="var(--icon-sm)" />
        {t('studio.loop.lane.upToDate')}
      </p>
    );
  }
  return (
    <Banner
      tone="attention"
      title={t('studio.loop.lane.moved', {
        count: lane.behindCount ?? moved.length,
        since: lane.since ?? '',
      })}
    >
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <p style={{ ...bodyText, margin: 0 }}>{t('studio.loop.lane.old', { id: lane.id })}</p>
        <MovedFiles moved={moved} />
        <div style={row}>
          <Button
            onClick={() => (onCatchUp ? onCatchUp() : onAction?.('lane.catchUp'))}
            disabled={!onCatchUp && !onAction}
            size="sm"
            variant="secondary"
            icon="git-merge"
          >
            {t('studio.loop.lane.catchUp')}
          </Button>
          <span style={captionText}>{t('studio.loop.lane.catchUpHelp')}</span>
        </div>
      </div>
    </Banner>
  );
}

export function LaneInfo({
  proto,
  lane,
  onAction,
  onCatchUp,
}: { proto: ProtoSample; lane: string; onCatchUp?: () => void } & {
  onAction?: (action: string) => void;
}) {
  const t = useT();
  const l = proto.lanes.find((x) => x.id === lane);
  if (!l) {
    return (
      <Panel>
        <p style={{ ...row, margin: 0 }}>
          <Icon name="git-branch" />
          <strong style={{ color: 'var(--text-strong)' }}>{t('studio.loop.proto.main')}</strong>
          <span translate="no" style={monoText}>
            main
          </span>
        </p>
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
          {t('studio.loop.lane.mainInfo', proto.merged)}
        </p>
      </Panel>
    );
  }
  return (
    <Panel>
      <p style={{ ...row, margin: 0 }}>
        <Icon name="git-branch" />
        <strong style={{ color: 'var(--text-strong)' }}>
          {t('studio.loop.lane.onTop', { id: l.id })}
        </strong>
        <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
          {l.branch}
        </span>
        <span style={{ flex: 1 }} />
        <Chip size="sm">
          {t(`studio.loop.lane.phase.${l.phase}`)} · <span translate="no">{l.agent}</span>
        </Chip>
      </p>
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
        {t('studio.loop.lane.changes', { screens: l.screens })}
      </p>
      <Drift onAction={onAction} onCatchUp={onCatchUp} lane={l} />
    </Panel>
  );
}
