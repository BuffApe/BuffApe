// The prototype in full screen, as design tools do it: a toolbar, journeys and screens on the left,
// the stage in the middle and, when a change is being planned, Plan a change on the right. It covers
// the frame, so the loop's rail and the agent's panel are out of the way.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
import { PlanPanel } from './FsPlan.tsx';
import { FsStage } from './FsStage.tsx';
import { FsToolbar } from './FsToolbar.tsx';
import { FS_VIEWS } from './fsViews.ts';
import { MOMENTS } from './moments.ts';
import { row } from './parts.tsx';
import type { JourneyDef, JourneyRole, LoopMoment, LoopSample } from './types.ts';

const DATA = ['full', 'empty', 'loading', 'error'] as const;

/** One role's journeys; the first journey is open, with its steps. */
function RoleJourneys({ role, first }: { role: JourneyRole; first?: JourneyDef }) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <span
        style={{
          ...captionText,
          textTransform: 'uppercase',
          letterSpacing: 'var(--tracking-caps)',
        }}
      >
        {role.role}
      </span>
      {role.journeys.map((j) => (
        <div key={j.id} style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <span
            style={{
              ...bodyText,
              display: 'flex',
              gap: 'var(--space-2)',
              alignItems: 'center',
              fontWeight: j === first ? 'var(--weight-bold)' : 'var(--weight-regular)',
              color: 'var(--text-strong)',
            }}
          >
            <Icon name={role.where === 'app' ? 'smartphone' : 'monitor'} size="var(--icon-sm)" />
            {j.name}
          </span>
          {j === first && <OpenSteps j={j} />}
        </div>
      ))}
    </div>
  );
}

function Left({ sample }: { sample: LoopSample }) {
  const t = useT();
  const first = sample.journeys[0]?.journeys[0];
  return (
    <aside
      aria-label={t('studio.loop.fs.left')}
      style={{
        height: '100%',
        overflow: 'auto',
        boxSizing: 'border-box',
        padding: 'var(--space-3)',
        display: 'grid',
        gap: 'var(--space-3)',
        alignContent: 'start',
        background: 'var(--surface-page)',
        borderInlineEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <Tabs
        label={t('studio.loop.fs.left')}
        value="journeys"
        onChange={() => {}}
        tabs={[
          ['journeys', t('studio.frame.page.journeys')],
          ['screens', t('studio.loop.fs.screens')],
        ]}
      />
      {sample.journeys.map((r) => (
        <RoleJourneys key={r.role} role={r} first={first} />
      ))}
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <span
          style={{
            ...captionText,
            textTransform: 'uppercase',
            letterSpacing: 'var(--tracking-caps)',
          }}
        >
          {t('studio.loop.fs.sampleData')}
        </span>
        <Tabs
          label={t('studio.loop.proto.data')}
          value="full"
          onChange={() => {}}
          tabs={DATA.map((d) => [d, t(`studio.loop.proto.data.${d}`)] as const)}
        />
      </div>
    </aside>
  );
}

function OpenSteps({ j }: { j: JourneyDef }) {
  const t = useT();
  return (
    <>
      <ol
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 'var(--space-1)',
        }}
      >
        {j.steps.map((s, n) => (
          <li
            key={s}
            style={{
              ...bodyText,
              padding: 'var(--space-1) var(--space-2)',
              borderRadius: 'var(--radius-control)',
              background: n === 0 ? 'var(--brand-tint)' : undefined,
            }}
          >
            {n + 1} · {s}
          </li>
        ))}
      </ol>
      <div style={row}>
        <Button size="sm" variant="secondary" icon="play">
          {t('studio.loop.proto.play')}
        </Button>
        <Button size="sm" variant="ghost" icon="undo-2">
          {t('studio.loop.proto.startOver')}
        </Button>
      </div>
    </>
  );
}

export function FullScreen({ sample, moment }: { sample: LoopSample; moment: LoopMoment }) {
  const t = useT();
  const view = FS_VIEWS[moment];
  if (!view) return null;
  return (
    <section
      aria-label={t('studio.loop.fs.label')}
      style={{
        height: '100%',
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr)',
        background: 'var(--surface-canvas)',
      }}
    >
      <FsToolbar sample={sample} view={view} />
      <div
        style={{
          display: 'grid',
          minHeight: 0,
          gridTemplateColumns: `minmax(14rem, 17rem) minmax(0, 1fr)${view.planning ? ' minmax(18rem, 23rem)' : ''}`,
        }}
      >
        <Left sample={sample} />
        <main
          style={{
            overflow: 'auto',
            minHeight: 0,
            backgroundImage: 'radial-gradient(var(--border-default) 1px, transparent 1px)',
            backgroundSize: 'var(--space-4) var(--space-4)',
          }}
        >
          <FsStage sample={sample} view={view} />
        </main>
        {view.planning && (
          <PlanPanel
            fs={sample.fs}
            base={t('studio.loop.fs.base', { change: sample.proto.change.id })}
            level={MOMENTS[moment].level}
          />
        )}
      </div>
    </section>
  );
}
