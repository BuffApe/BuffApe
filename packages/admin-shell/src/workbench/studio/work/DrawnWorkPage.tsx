// Work: the product's home once the first build starts. One board, what waits for the person on top,
// the servers' versions, and under it the merge queue or the first build's worktrees.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Place, WithHostSide } from '../frame/Place.tsx';
import { Segmented } from '../frame/Segmented.tsx';
import { ClashWarning, OneAtATime, OtherWorktrees, Worktrees } from './FirstBuild.tsx';
import { D, Mono, Row, Seal, Stack, strong, useTx } from './parts.tsx';
import { Queue } from './Queue.tsx';
import { Board } from './Swimlanes.tsx';
import type { Banner as BannerData, ServerChip, WorkCallbacks, WorkView } from './types.ts';
import { Waiting } from './Waiting.tsx';

function Servers({ list }: { list: readonly ServerChip[] }) {
  const t = useT();
  return (
    <ul
      aria-label={t('studio.later.servers')}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        gap: 'var(--space-2)',
        flexWrap: 'wrap',
      }}
    >
      {list.map((s) => (
        <li
          key={s.name}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            minBlockSize: 'var(--control-md)',
            paddingInline: 'var(--space-3)',
            border: `var(--border-width-hairline) solid ${s.state === 'ok' ? 'var(--border-hairline)' : 'var(--error-border)'}`,
            borderRadius: 'var(--radius-pill)',
            fontSize: 'var(--font-size-label)',
          }}
        >
          <Icon
            name={s.state === 'ok' ? 'circle-check' : 'circle-alert'}
            size="var(--icon-sm)"
            label={t(s.state === 'ok' ? 'admin.status.healthy' : 'admin.status.down')}
            style={{ color: s.state === 'ok' ? 'var(--success-ink)' : 'var(--error-ink)' }}
          />
          <b style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-medium)' }}>
            {s.name}
          </b>
          <Mono>{s.version}</Mono>
          {s.state === 'hurt' && <span>{t('studio.later.hurting')}</span>}
        </li>
      ))}
    </ul>
  );
}

const NOTICE_TONE = {
  hotfix: 'error',
  paused: 'attention',
  unplanned: 'attention',
  added: 'success',
  wentBack: 'success',
} as const;

function Notice({ b, onAction }: { b: BannerData } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  const f = b.facts ?? {};
  const data = {
    ref: b.ref ?? '',
    ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v)])),
  };
  return (
    <Banner
      tone={NOTICE_TONE[b.kind]}
      title={tx(`studio.later.banner.${b.kind}.title`, data)}
      action={
        b.kind === 'paused' ? (
          <Button
            onClick={() => onAction?.('banner.resume')}
            disabled={!onAction}
            variant="secondary"
            size="sm"
          >
            {t('studio.later.banner.resume')}
          </Button>
        ) : undefined
      }
    >
      <Stack gap="var(--space-2)">
        <span>{tx(`studio.later.banner.${b.kind}.line`, data)}</span>
        {b.kind === 'hotfix' && (
          <Row>
            <Button
              onClick={() => onAction?.('banner.hotfix.back')}
              disabled={!onAction}
              size="sm"
              icon="undo-2"
            >
              {tx('studio.later.banner.hotfix.back', { ref: String(f.back ?? '') })}
            </Button>
            <Seal />
            <Button
              onClick={() => onAction?.('banner.hotfix.issue')}
              disabled={!onAction}
              variant="ghost"
              size="sm"
            >
              {t('studio.later.banner.hotfix.issue')}
            </Button>
          </Row>
        )}
      </Stack>
    </Banner>
  );
}

function Notices({
  list,
  onAction,
}: { list: readonly BannerData[] } & { onAction?: (action: string) => void }) {
  return (
    <>
      {list.map((b) => (
        <Notice onAction={onAction} key={b.kind} b={b} />
      ))}
    </>
  );
}

function WorkLead({ view }: { view: WorkView }) {
  const t = useT();
  const tx = useTx();
  return (
    <span>
      {tx('studio.later.work.lead', {
        coder: view.coder || t('admin.status.unknown'),
        validator: view.validator || t('admin.status.unknown'),
      })}{' '}
      <span style={strong}>{t('studio.later.work.change')}</span>
    </span>
  );
}

interface WorkPageProps extends WorkCallbacks {
  preparation?: ReactNode;
  view: WorkView;
  where: string;
  onPlan?: () => void;
  group?: 'milestone' | 'agent';
  onGroup?: (group: 'milestone' | 'agent') => void;
  onClash?: (change: string, label: string) => void;
  onWaiting?: (action: string) => void;
}

function WorkActions({
  onPlan,
  onAction,
  group = 'milestone',
  onGroup,
}: Pick<WorkPageProps, 'onPlan' | 'group' | 'onGroup'> & { onAction?: (action: string) => void }) {
  const t = useT();
  const pick =
    onGroup ??
    (onAction
      ? (g: 'milestone' | 'agent') =>
          onAction(`work.by${g === 'milestone' ? 'Milestone' : 'Agent'}`)
      : undefined);
  return (
    <>
      <Segmented
        label={t('studio.work.lanes')}
        value={group}
        onChange={pick}
        options={[
          { value: 'milestone', label: t('studio.later.work.byMilestone') },
          { value: 'agent', label: t('studio.later.work.byAgent') },
        ]}
      />
      <Button disabled={!onPlan} variant="secondary" size="sm" icon="list-checks" onClick={onPlan}>
        {t('studio.later.work.plan')}
      </Button>
    </>
  );
}

function WorkContent({
  view,
  where,
  onMerge,
  onSelect,
  onAction,
  onClash,
  onWaiting,
}: Pick<WorkPageProps, 'view' | 'where' | 'onMerge' | 'onSelect' | 'onClash' | 'onWaiting'> & {
  onAction?: (action: string) => void;
}) {
  return (
    <Stack>
      {view.banners && <Notices onAction={onAction} list={view.banners} />}
      {view.servers && <Servers list={view.servers} />}
      <Waiting onAction={onWaiting ?? onAction} list={view.waiting} />
      {view.queue && <Queue onAction={onAction} q={view.queue} />}
      {view.first?.clash && <ClashWarning onAction={onAction} clash={view.first.clash} />}
      {view.first?.clashes?.map((clash) => (
        <ClashWarning
          onAction={onAction}
          onBoth={onClash}
          key={`${clash.a}/${clash.b}`}
          clash={clash}
        />
      ))}
      <Board lanes={view.lanes} cards={view.cards} {...{ onAction, onMerge, onSelect }} />
      {view.first && (
        <>
          {view.first.queue && <OneAtATime q={view.first.queue} />}
          <Worktrees list={view.first.worktrees} where={where} />
          {!!view.first.others?.length && <OtherWorktrees list={view.first.others} />}
        </>
      )}
    </Stack>
  );
}

export function WorkPage({
  preparation,
  view,
  where,
  onPlan,
  onMerge,
  onSelect,
  onAction,
  group,
  onGroup,
  onClash,
  onWaiting,
}: WorkPageProps & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Page
      crumbs={[t('studio.frame.page.work')]}
      title={
        <>
          <D>{view.milestone}</D>
          {', '}
          {t(`studio.later.work.stage.${view.stage}`)}
        </>
      }
      sub={<WorkLead view={view} />}
      actions={<WorkActions onAction={onAction} onPlan={onPlan} group={group} onGroup={onGroup} />}
    >
      <Place id="tabs:work" />
      <WithHostSide id="side:work">
        {preparation}
        <WorkContent
          onAction={onAction}
          onClash={onClash}
          onWaiting={onWaiting}
          view={view}
          where={where}
          onMerge={onMerge}
          onSelect={onSelect}
        />
      </WithHostSide>
    </Page>
  );
}
