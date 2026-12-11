// Step 2, the plan: milestones and their changes (files in `plan/changes/`, each with what it
// depends on and what it touches, so they can be built side by side) and the extensions the agent
// picked from the library.
import { PLAN_EXTENSION_KINDS } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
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

import { DocHeading, SavedMark, StepSlot } from './one/StepParts.tsx';
import { PlanningChoice as ChoiceCard } from './PlanningChoice.tsx';
import { Path, row, Seal } from './parts.tsx';
import type { StepDraft } from './SaveStep.tsx';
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
          <strong translate={e.kind ? 'no' : undefined} style={{ color: 'var(--text-strong)' }}>
            {e.name}
          </strong>
          {e.by && (
            <span translate="no" style={captionText}>
              {t('studio.loop.plan.by', { by: e.by })}
            </span>
          )}
          {e.picked === 'you' && <Seal>{t('studio.loop.money')}</Seal>}
        </span>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{e.why}</span>
      </span>
      {e.kind ? (
        e.extra && (
          <span style={{ display: 'grid', justifyItems: 'end', ...captionText }}>
            {t('studio.loop.plan.extra', { extra: e.extra })}
          </span>
        )
      ) : (
        <span style={{ display: 'grid', justifyItems: 'end', ...captionText }}>
          <span>{e.price ?? t('studio.loop.plan.free')}</span>
          <span>
            {t(e.picked === 'you' ? 'studio.loop.plan.byYou' : 'studio.loop.plan.byAgent')}
          </span>
        </span>
      )}
    </li>
  );
}

const kindKey = {
  use: 'use',
  improve: 'improve',
  'build to share': 'share',
  request: 'request',
  'product only': 'own',
} as const;

/** The plan's lines by kind, in the plan's order of kinds; library picks with no kind, as one list. */
function groups(extensions: readonly PlanExtension[]) {
  const plain = extensions.filter((e) => !e.kind);
  return [
    ...(plain.length ? [{ kind: undefined, items: plain }] : []),
    ...PLAN_EXTENSION_KINDS.map((kind) => ({
      kind,
      items: extensions.filter((e) => e.kind === kind),
    })).filter((group) => group.items.length),
  ];
}

/** A unique key per line: the same name may appear twice in one kind, its why tells them apart. */
const lineKey = (e: PlanExtension) => `${e.kind ?? ''}|${e.id}|${e.why}|${e.extra ?? ''}`;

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
        {sample.extensions.some((e) => e.kind)
          ? t('studio.loop.plan.kinds')
          : t('studio.loop.plan.picked', { agent: sample.product.agent.name })}
      </p>
      {groups(sample.extensions).map(({ kind, items }) => (
        <section key={kind ?? ''} style={{ display: 'grid', gap: 'var(--space-2)' }}>
          {kind && (
            <span style={captionText}>
              {t(`studio.loop.plan.kind.${kindKey[kind]}`, { count: items.length })}
            </span>
          )}
          <ul style={list}>
            {items.map((e) => (
              <ExtensionLine key={lineKey(e)} e={e} />
            ))}
          </ul>
        </section>
      ))}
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
  /** The step's "Your turn" card; drawn without one, the page shows only the step's own. */
  card?: ReactNode;
} & Opening;

export function PlanPage({
  sample,
  onNext,
  onLibrary,
  onAction,
  draft,
  card,
  ...opening
}: PlanPageProps) {
  const t = useT();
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
      actions={<SavedMark saved={draft?.save?.state === 'saved'} />}
    >
      <Place id="tabs:plan" />
      <StepSlot
        card={card}
        shown={milestones.length > 0}
        step="plan"
        agent={sample.product.agent.name}
        draft={draft}
        onNext={onNext}
      />
      {milestones.length > 0 && <DocHeading step="plan" />}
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

type BodyProps = Omit<Parameters<typeof PlanPage>[0], 'onNext' | 'card'>;
function PlanBody({ sample, draft, onLibrary, onAction, ...opening }: BodyProps) {
  const t = useT();
  const tx = useTx();
  const { milestones, extensions, choices } = sample;
  const byId = new Map(extensions.map((e) => [e.id, e]));
  const agent = sample.product.agent.name;
  const writing = draft?.writing && milestones.length === 0;
  return (
    <>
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
