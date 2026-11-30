import { useLocale, useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { JourneyDetail } from './JourneyDetail.tsx';
import type { JourneysSample } from './JourneysPage.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { JourneyDef } from './types.ts';

type Role = JourneysSample['journeys'][number];
/** One journey: its steps, each on a screen, and what it does to the data. */
function JourneyPanel({
  j,
  where,
  onPlay,
}: {
  j: JourneyDef;
  where: string;
  onPlay?: (id: string) => void;
}) {
  const t = useT();
  return (
    <Panel
      title={j.name}
      action={
        <ReasonButton
          size="sm"
          variant="ghost"
          icon="play"
          disabled={!onPlay}
          why={!onPlay ? t('studio.loop.planning.why.play') : undefined}
          onClick={() => onPlay?.(j.id)}
        >
          {t('studio.loop.journeys.play')}
        </ReasonButton>
      }
    >
      {j.file ? <JourneyDetail journey={j} /> : <Steps j={j} where={where} />}
      {j.data && (
        <p
          style={{
            ...bodyText,
            margin: 0,
            display: 'flex',
            gap: 'var(--space-2)',
            color: 'var(--text-muted)',
          }}
        >
          <Icon name="list-checks" size="var(--icon-md)" />
          {j.data}
        </p>
      )}
    </Panel>
  );
}

export function Journeys({ role, onPlay }: { role: Role; onPlay?: (id: string) => void }) {
  return (
    <div
      role="tabpanel"
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        gridTemplateColumns: role.journeys.some((journey) => journey.file)
          ? 'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))'
          : 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))',
        alignItems: 'start',
      }}
    >
      {role.journeys.map((j) => (
        <JourneyPanel
          key={`${role.role}:${role.where}:${j.id}`}
          j={j}
          where={role.where}
          onPlay={onPlay}
        />
      ))}
    </div>
  );
}

function Steps({ j, where }: { j: JourneyDef; where: string }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <ol
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-2)',
      }}
    >
      {j.steps.map((s, i) => (
        <li key={s} style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>
          <span
            aria-hidden="true"
            style={{
              flex: 'none',
              width: 'var(--space-6)',
              height: 'var(--space-6)',
              borderRadius: 'var(--radius-pill)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--surface-sunken)',
              color: 'var(--text-body)',
              fontSize: 'var(--font-size-caption)',
              fontWeight: 'var(--weight-bold)',
            }}
          >
            {new Intl.NumberFormat(locale).format(i + 1)}
          </span>
          <span style={{ display: 'grid' }}>
            <strong style={{ color: 'var(--text-strong)' }}>{s}</strong>
            {where && (
              <span style={captionText}>
                {where === 'app' || where === 'console' ? t(`studio.loop.where.${where}`) : where}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
