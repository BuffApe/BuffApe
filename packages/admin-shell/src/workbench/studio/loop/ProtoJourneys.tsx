// The journeys that drive the apps, beside the canvas: pick one, play it step by step, and see what
// it does to the data.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Select } from '../../../components/Select.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { PreviewGroup } from './PrototypePreviewToolbar.tsx';
import { row } from './parts.tsx';
import type { PlayableJourney } from './prototype-bridge.ts';
import type { JourneyRole, LoopSample } from './types.ts';

export function plannedJourney(roles: readonly JourneyRole[], journey: PlayableJourney) {
  const matches = roles.flatMap((group) =>
    group.journeys.flatMap((entry) =>
      entry.id === journey.key || entry.name === journey.title ? [{ role: group.role, entry }] : [],
    ),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function groupJourneys(journeys: readonly PlayableJourney[], roles: readonly JourneyRole[]) {
  const groups = new Map<string | undefined, PlayableJourney[]>();
  for (const journey of journeys) {
    const role = journey.role || plannedJourney(roles, journey)?.role;
    const group = groups.get(role) ?? [];
    group.push(journey);
    groups.set(role, group);
  }
  return Array.from(groups, ([role, journeys]): PreviewGroup => ({ role, journeys }));
}

function StepList({ steps, step }: { steps: readonly string[]; step: number }) {
  return (
    <ol
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-1)' }}
    >
      {steps.map((s, n) => (
        <li
          key={s}
          aria-current={n === step ? 'step' : undefined}
          style={{
            ...bodyText,
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
            padding: 'var(--space-1) var(--space-2)',
            borderRadius: 'var(--radius-control)',
            background: n === step ? 'var(--brand-tint)' : undefined,
            color: n === step ? 'var(--brand-ink)' : 'var(--text-body)',
            fontWeight: n === step ? 'var(--weight-bold)' : 'var(--weight-regular)',
          }}
        >
          {n < step ? <Icon name="check" size="var(--icon-sm)" /> : <span>{n + 1}</span>}
          {s}
        </li>
      ))}
    </ol>
  );
}

export function ProtoJourneys({
  sample,
  step,
  journey,
  playing,
  onJourney,
  onPlayer,
}: {
  sample: Pick<LoopSample, 'journeys'>;
  step: number;
  journey?: string;
  playing?: boolean;
  onJourney?: (id: string) => void;
  onPlayer?: (action: 'play' | 'next' | 'start') => void;
}) {
  const t = useT();
  const all = sample.journeys.flatMap((r) => r.journeys.map((j) => ({ ...j, role: r.role })));
  const j = all.find((j) => j.id === journey) ?? all[0];
  if (!j) return null;
  return (
    <Panel title={t('studio.loop.proto.journeys')}>
      <Select
        label={t('studio.loop.proto.journey')}
        labelHidden
        value={j.id}
        disabled={!onJourney}
        onChange={(id) => onJourney?.(id)}
        options={all.map((x) => ({ value: x.id, label: `${x.role}: ${x.name}` }))}
      />
      <Player
        onPlayer={onPlayer}
        playing={playing}
        count={j.steps.length}
        status={
          <span style={{ ...captionText, minInlineSize: 0, overflowWrap: 'anywhere' }}>
            <strong style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-bold)' }}>
              {j.name}
            </strong>
            {j.steps.length > 0 && ' · '}
            {j.steps.length > 0 &&
              t('studio.loop.proto.stepOf', { n: step + 1, count: j.steps.length })}
          </span>
        }
      />
      <StepList steps={j.steps} step={step} />
      <p
        style={{
          ...captionText,
          margin: 0,
          display: 'flex',
          gap: 'var(--space-2)',
          fontWeight: 'var(--weight-regular)',
        }}
      >
        <Icon name="list-checks" size="var(--icon-sm)" />
        {j.data}
      </p>
    </Panel>
  );
}

function Player({
  onPlayer,
  playing,
  count,
  status,
}: {
  onPlayer?: (action: 'play' | 'next' | 'start') => void;
  playing?: boolean;
  count: number;
  status: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          alignItems: 'center',
          gap: 'var(--space-2)',
          minInlineSize: 0,
        }}
      >
        {status}
        <Button
          size="sm"
          variant="secondary"
          icon="play"
          aria-pressed={playing}
          disabled={!onPlayer || !count}
          onClick={() => onPlayer?.('play')}
        >
          {t('studio.loop.proto.play')}
        </Button>
      </div>
      <div style={row}>
        <Button
          size="sm"
          variant="ghost"
          iconEnd="chevron-right"
          disabled={!onPlayer || !count}
          onClick={() => onPlayer?.('next')}
        >
          {t('studio.loop.proto.next')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon="undo-2"
          disabled={!onPlayer || !count}
          onClick={() => onPlayer?.('start')}
        >
          {t('studio.loop.proto.startOver')}
        </Button>
      </div>
    </>
  );
}
