// Step 2, the plan: milestones and their changes (files in `plan/changes/`, each with what it
// depends on and what it touches, so they can be built side by side) and the extensions the agent
// picked from the library.
import { useT } from '@buffcore/i18n/react';
import { Disclosure } from '../../../components/Disclosure.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { Place } from '../frame/Place.tsx';
import type { PlanExtension } from '../types.ts';
import { useTx } from '../work/parts.tsx';
import { Milestones, type Opening } from './PlanMilestones.tsx';
import { ReasonButton } from './ReasonButton.tsx';

const list = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'grid',
  gap: 'var(--space-3)',
} as const;

import { PlanningChoice as ChoiceCard } from './PlanningChoice.tsx';
import { Path, row, Seal } from './parts.tsx';
import { nextReason, type StepDraft, StepNotes } from './SaveStep.tsx';
import type { LoopSample } from './types.ts';

export type PlanSample = Pick<LoopSample, 'milestones' | 'extensions'> & {
  product: { agent: { name: string } };
  choices?: Pick<LoopSample['choices'], 'm1'>;
};

/** An extension in the plan: what it does, what it costs, who picked it. */
function ExtensionLine({ e }: { e: PlanExtension }) {
  const t = useT();
  return (
    <li style={{ ...row, alignItems: 'flex-start', gap: 'var(--space-3)' }}>
      <Icon name="layers" />
      <span style={{ display: 'grid', flex: '1 1 14rem', minWidth: 0 }}>
        <span style={row}>
          <strong style={{ color: 'var(--text-strong)' }}>{e.name}</strong>
          <span translate="no" style={captionText}>
            {t('studio.loop.plan.by', { by: e.by })}
          </span>
          {e.picked === 'you' && <Seal>{t('studio.loop.money')}</Seal>}
        </span>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{e.why}</span>
      </span>
      <span style={{ display: 'grid', justifyItems: 'end', ...captionText }}>
        <span>{e.price ?? t('studio.loop.plan.free')}</span>
        <span>{t(e.picked === 'you' ? 'studio.loop.plan.byYou' : 'studio.loop.plan.byAgent')}</span>
      </span>
    </li>
  );
}

function Extensions({
  sample,
  onLibrary,
}: {
  sample: PlanSample;
  onLibrary?: () => void;
  onAction?: (action: string) => void;
}) {
  const t = useT();
  return (
    <Panel
      title={t('studio.loop.plan.extensions')}
      action={
        <ReasonButton size="sm" variant="secondary" disabled={!onLibrary} onClick={onLibrary}>
          {t('studio.loop.plan.library')}
        </ReasonButton>
      }
    >
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
        {t('studio.loop.plan.picked', { agent: sample.product.agent.name })}
      </p>
      <ul style={list}>
        {sample.extensions.map((e) => (
          <ExtensionLine key={e.id} e={e} />
        ))}
      </ul>
      <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
        {t('studio.loop.plan.foot')} <Path>ape add</Path>
      </p>
    </Panel>
  );
}

type PlanPageProps = {
  sample: PlanSample;
  onNext?: (label: string) => void;
  onLibrary?: () => void;
  onAction?: (action: string) => void;
  /** (BC-D41): the step's save, why its next waits, its turn still writing. */
  draft?: StepDraft;
} & Opening;

export function PlanPage({
  sample,
  onNext,
  onLibrary,
  onAction,
  draft,
  ...opening
}: PlanPageProps) {
  const t = useT();
  const label = t('studio.loop.plan.next');
  const { milestones, choices } = sample;
  const total = milestones.reduce((n, m) => n + m.changes.length, 0);
  const writing = draft?.writing && milestones.length === 0;
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 2 }), t('studio.frame.page.plan')]}
      title={
        writing || milestones.length === 0
          ? t('studio.frame.page.plan')
          : t('studio.loop.plan.title', { milestones: milestones.length, changes: total })
      }
      sub={
        <>
          {choices && !writing ? t('studio.loop.plan.lead') : t('studio.loop.plan.files')}{' '}
          <Path>plan/changes/</Path>
        </>
      }
      actions={
        (writing || milestones.length > 0) && (
          <ReasonButton
            size="sm"
            why={nextReason(draft, t)}
            disabled={!onNext}
            onClick={() => onNext?.(label)}
          >
            {label}
          </ReasonButton>
        )
      }
    >
      <Place id="tabs:plan" />
      <PlanBody
        sample={sample}
        draft={draft}
        onLibrary={onLibrary}
        onAction={onAction}
        {...opening}
      />
    </Page>
  );
}

type BodyProps = Omit<Parameters<typeof PlanPage>[0], 'onNext'>;
function PlanBody({ sample, draft, onLibrary, onAction, ...opening }: BodyProps) {
  const t = useT();
  const tx = useTx();
  const { milestones, extensions, choices } = sample;
  const byId = new Map(extensions.map((e) => [e.id, e]));
  const agent = sample.product.agent.name;
  const writing = draft?.writing && milestones.length === 0;
  return (
    <>
      {draft && <StepNotes draft={draft} agent={agent} />}
      {writing ? (
        <EmptyState icon="pencil" title={t('studio.loop.planning.writing.empty', { agent })}>
          {t('studio.loop.planning.writing.emptyBody', { file: 'plan/roadmap.md' })}
        </EmptyState>
      ) : (
        milestones.length === 0 && (
          <EmptyState icon="list-checks" title={t('studio.loop.plan.none')}>
            {tx('studio.loop.plan.noneBody', { agent })}
          </EmptyState>
        )
      )}
      {milestones.length === 0 && (
        <Disclosure summary={t('studio.loop.planning.referenceFolder.summary')}>
          <p style={{ ...bodyText, margin: 0, overflowWrap: 'anywhere' }}>
            {t('studio.loop.planning.referenceFolder.before')}{' '}
            <code translate="no" style={monoText}>
              {JSON.stringify({ permissions: { additionalDirectories: ['../<folder>'] } })}
            </code>{' '}
            {t('studio.loop.planning.referenceFolder.after')}
          </p>
        </Disclosure>
      )}
      {choices && !writing && (
        <ChoiceCard onAction={onAction} def={choices.m1} agent={sample.product.agent.name} />
      )}
      {milestones.length > 0 && <Milestones milestones={milestones} uses={byId} {...opening} />}
      {extensions.length > 0 && <Extensions sample={sample} onLibrary={onLibrary} />}
    </>
  );
}
