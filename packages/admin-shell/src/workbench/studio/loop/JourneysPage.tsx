// Step 4, the journeys per role: each step tied to a screen and to what it does to the data. The
// prototype plays them, and later they run as end-to-end tests.
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { Place } from '../frame/Place.tsx';
import { Journeys } from './JourneyPanels.tsx';
import { DocHeading, SavedMark, StepSlot } from './one/StepParts.tsx';
import { PlanningChoice as ChoiceCard } from './PlanningChoice.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { StepDraft } from './SaveStep.tsx';
import type { JourneyRole, LoopSample } from './types.ts';

type Role = Omit<JourneyRole, 'where'> & { where: string };
export interface JourneysSample {
  product: { agent: { name: string } };
  journeys: readonly Role[];
  brief: Pick<LoopSample['brief'], 'kind'>;
  choices?: Pick<LoopSample['choices'], 'first'>;
}

/** (UX-026): the empty page's way in, its label the words it sends. */
function Start({
  agent,
  onStart,
  writing,
}: {
  agent: string;
  onStart?: (label: string) => void;
  writing?: boolean;
}) {
  const t = useT();
  const label = t('studio.loop.planning.journeys.write');
  return (
    <Panel>
      <EmptyState icon="users" title={t('studio.loop.planning.journeys.empty')}>
        {t('studio.loop.planning.journeys.emptyBody', { agent })}
      </EmptyState>
      <span style={{ justifySelf: 'center' }}>
        <ReasonButton
          size="sm"
          icon="sparkles"
          disabled={!onStart}
          why={writing ? t('studio.loop.planning.why.writing', { agent }) : undefined}
          onClick={() => onStart?.(label)}
        >
          {label}
        </ReasonButton>
      </span>
    </Panel>
  );
}

interface JourneysPageProps {
  sample: JourneysSample;
  role?: string;
  onRole?: (role: string) => void;
  onPlay?: (id: string) => void;
  onNext?: (label: string) => void;
  onAction?: (action: string) => void;
  /**: an empty page's start, sent to Journeys' chat. */
  onStart?: (label: string) => void;
  /** (BC-D41): the step's save, why its next waits, its turn still writing. */
  draft?: StepDraft;
  /** The step's "Your turn" card; drawn without one, the page shows only the step's own. */
  card?: ReactNode;
}

export function JourneysPage({
  sample,
  role,
  onRole,
  onPlay,
  onNext,
  onAction,
  onStart,
  draft,
  card,
}: JourneysPageProps) {
  const t = useT();
  const roles = sample.journeys;
  const count = roles.reduce((n, r) => n + r.journeys.length, 0);
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 4 }), t('studio.frame.page.journeys')]}
      title={
        count === 0
          ? t('studio.frame.page.journeys')
          : t('studio.loop.journeys.title', { count, roles: roles.length })
      }
      sub={t('studio.loop.journeys.lead')}
      actions={<SavedMark saved={draft?.save?.state === 'saved'} />}
    >
      <StepSlot
        card={card}
        shown={count > 0}
        step="journeys"
        agent={sample.product.agent.name}
        draft={draft}
        why={draft?.why}
        onNext={onNext}
      />
      {count > 0 && <DocHeading step="journeys" />}
      <JourneysBody
        sample={sample}
        draft={draft}
        role={role}
        onRole={onRole}
        onPlay={onPlay}
        onAction={onAction}
        onStart={onStart}
      />
    </Page>
  );
}

type BodyProps = Omit<Parameters<typeof JourneysPage>[0], 'onNext' | 'card'>;
function JourneysBody({ sample, draft, role, onRole, onPlay, onAction, onStart }: BodyProps) {
  const t = useT();
  const { locale } = useLocale();
  const roles = sample.journeys;
  const count = roles.reduce((n, r) => n + r.journeys.length, 0);
  const first = roles.find((item) => item.role === role) ?? roles[0];
  return (
    <>
      {sample.choices && (
        <ChoiceCard
          onAction={onAction}
          def={sample.choices.first}
          agent={sample.product.agent.name}
        />
      )}
      {count === 0 ? (
        <Start agent={sample.product.agent.name} onStart={onStart} writing={draft?.writing} />
      ) : (
        <JourneyTabs
          label={t('studio.loop.journeys.roles')}
          value={first?.role ?? ''}
          onChange={onRole}
          disabled={!onRole}
          tabs={roles.map(
            (r) =>
              [
                r.role,
                `${r.role} (${new Intl.NumberFormat(locale).format(r.journeys.length)})`,
              ] as const,
          )}
        />
      )}
      <Place id="tabs:journeys" />
      {first && <Journeys role={first} onPlay={onPlay} />}
      {sample.brief.kind && (
        <Banner tone="info" icon="user">
          {t(`studio.loop.journeys.${sample.brief.kind}`)}
        </Banner>
      )}
    </>
  );
}

function JourneyTabs(props: Parameters<typeof Tabs>[0]) {
  const t = useT();
  if (!props.disabled) return <Tabs {...props} />;
  return (
    <div role="tablist" aria-label={props.label} style={{ display: 'flex', gap: 'var(--space-2)' }}>
      {props.tabs.map(([id, label]) => (
        <ReasonButton
          key={id}
          role="tab"
          aria-selected={id === props.value}
          disabled
          why={t('studio.loop.planning.why.roles')}
          size="sm"
          variant="ghost"
        >
          {label}
        </ReasonButton>
      ))}
    </div>
  );
}
