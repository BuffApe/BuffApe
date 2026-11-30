// One generation run: where it is, its totals against the estimate, each item's checks, AI QA and
// cost, and beside them its facts and input. While it works, the one action is "Cancel run"; once
// done, where its set is now: in review ("Open the review"), or published, sent back or rolled back
// ("Open set"). A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import { KV } from '../../components/KV.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import { SetStateBadge } from '../inbox/SetFacts.tsx';
import { Section } from '../people/Section.tsx';
import type { RunDetail } from './generation-types.ts';
import { BackButton, type Kinds, useKindName } from './labels.tsx';
import { RunItems } from './RunItems.tsx';
import { RunStatusBadge } from './RunLabels.tsx';

export interface RunViewProps {
  run: RunDetail;
  kinds: Kinds;
  names: Names;
  onBack: () => void;
  onOpenItem: (itemId: string) => void;
  onOpenSet: () => void;
  /** Opens the set's review in the Inbox. */
  onOpenReview: () => void;
  /** Asks before the run stops. */
  onCancel: () => void;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** The run's facts and input, beside the page. */
function RunFacts({
  run,
  kinds,
  names,
  onOpenSet,
}: Omit<RunViewProps, 'onBack' | 'onOpenItem' | 'onOpenReview' | 'onCancel'>) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  return (
    <>
      <Panel
        title={t('admin.generation.run.facts')}
        action={
          <Button size="sm" variant="ghost" icon="layers" onClick={onOpenSet}>
            {t('admin.generation.run.openSet')}
          </Button>
        }
      >
        <KV
          items={[
            [
              t('admin.generation.field.run'),
              <span key="id" style={monoText}>
                {run.displayId}
              </span>,
            ],
            [t('admin.generation.field.status'), <RunStatusBadge key="s" status={run.status} />],
            [t('admin.content.field.kind'), kindName(run.kind)],
            [
              t('admin.generation.field.purpose'),
              <span key="p" translate="no" style={monoText}>
                {run.purpose}
              </span>,
            ],
            [
              t('admin.content.field.set'),
              <span
                key="set"
                style={{
                  display: 'flex',
                  gap: 'var(--space-2)',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                {run.setTitle}
                <SetStateBadge state={run.setState} />
              </span>,
            ],
            [
              t('admin.generation.field.started'),
              t('admin.inbox.set.createdBy', {
                date: f.dateTime(run.startedAt),
                by: names[run.startedBy] ?? run.startedBy,
              }),
            ],
            ...(run.endedAt
              ? [[t('admin.generation.field.ended'), f.dateTime(run.endedAt)] as const]
              : []),
          ]}
        />
      </Panel>
      <Panel title={t('admin.generation.field.input')}>
        <JsonView value={run.input} label={t('admin.generation.field.input')} />
      </Panel>
    </>
  );
}

/** What a done run's set is doing now, and the way to it: its review while it waits there. */
function DoneBar({
  run,
  onOpenReview,
  onOpenSet,
}: Pick<RunViewProps, 'run' | 'onOpenReview' | 'onOpenSet'>) {
  const t = useT();
  // In review, or in `qa` while an item sent back regenerates: its review stays open.
  const reviewing = run.setState === 'in_review' || run.setState === 'qa';
  return (
    <ActionBar
      status={t(`admin.generation.run.set.${run.setState}`)}
      primary={
        reviewing ? (
          <Button icon="inbox" onClick={onOpenReview}>
            {t('admin.content.set.openReview')}
          </Button>
        ) : (
          <Button icon="layers" onClick={onOpenSet}>
            {t('admin.generation.run.openSet')}
          </Button>
        )
      }
    />
  );
}

export function RunView({
  run,
  kinds,
  names,
  onBack,
  onOpenItem,
  onOpenSet,
  onOpenReview,
  onCancel,
  notice,
  overlay,
}: RunViewProps) {
  const t = useT();
  const f = useFormat();
  // An item a later run took over counts there, not here.
  const count = (result: string) =>
    run.items.filter((i) => !i.movedTo && i.qa.result === result).length;
  const working = run.status === 'queued' || run.status === 'running';
  const done = run.items.length - count('working');

  const actionBar = working ? (
    <ActionBar
      status={t('admin.generation.run.progress', { done, total: run.items.length })}
      primary={
        <Button variant="danger" icon="x" onClick={onCancel}>
          {t('admin.generation.cancel.action')}
        </Button>
      }
    />
  ) : run.status === 'done' ? (
    <DoneBar run={run} onOpenReview={onOpenReview} onOpenSet={onOpenSet} />
  ) : undefined;

  return (
    <Page
      audit={false}
      title={run.setTitle}
      sub={t('admin.generation.run.sub', { id: run.displayId })}
      actions={<BackButton label={t('admin.generation.runs.back')} onBack={onBack} />}
      margin={<RunFacts run={run} kinds={kinds} names={names} onOpenSet={onOpenSet} />}
      actionBar={actionBar}
    >
      {notice}
      {run.status === 'queued' && (
        <Banner tone="info" icon="clock" title={t('admin.generation.run.queued')}>
          {t('admin.generation.run.queuedBody')}
        </Banner>
      )}
      {run.status === 'cancelled' && (
        <Banner tone="neutral" title={t('admin.generation.run.cancelled')}>
          {t('admin.generation.run.cancelledBody')}
        </Banner>
      )}
      {run.status === 'failed' && (
        <Banner tone="error" title={t('admin.generation.run.failed')}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
            {t('admin.generation.run.failedBody')}
            {run.error && (
              <span translate="no" style={monoText}>
                {run.error}
              </span>
            )}
          </span>
        </Banner>
      )}
      <Metrics
        label={t('admin.generation.run.totals')}
        items={[
          { label: t('admin.generation.field.items'), value: f.number(run.items.length) },
          { label: t('admin.generation.result.passed'), value: f.number(count('passed')) },
          {
            label: t('admin.generation.result.regenerated'),
            value: f.number(count('regenerated')),
          },
          { label: t('admin.generation.result.flagged'), value: f.number(count('flagged')) },
          {
            label: t('admin.generation.field.cost'),
            value: f.microUsd(run.costMicro),
            detail:
              run.estimateMicro === null
                ? t('admin.generation.run.noEstimate')
                : t('admin.generation.run.estimated', { cost: f.microUsd(run.estimateMicro) }),
          },
        ]}
      />
      <Section title={t('admin.inbox.set.items')}>
        <RunItems items={run.items} onOpenItem={onOpenItem} />
      </Section>
      {overlay}
    </Page>
  );
}
