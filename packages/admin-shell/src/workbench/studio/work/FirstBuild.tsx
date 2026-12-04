// What the first build shows under the board: the clash warning, one merge at a time, and the
// worktrees. Every state comes from git and ape, not the agent.
import { formatList, formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { D, Mono, muted, Row, small, useTx } from './parts.tsx';
import { Steps } from './Steps.tsx';
import type { Clash, FirstQueue, OtherWorktree, Worktree } from './types.ts';

export function ClashWarning({
  clash,
  onAction,
  onBoth,
}: { clash: Clash; onBoth?: (change: string, label: string) => void } & {
  onAction?: (action: string) => void;
}) {
  const t = useT();
  const tx = useTx();
  const { locale } = useLocale();
  const shared = formatList(
    locale,
    clash.entities?.map((entity) =>
      t(`studio.later.clash.entity.${entity.kind}`, { name: entity.name }),
    ) ?? [...(clash.shared ?? [])],
  );
  return (
    <Banner
      tone="attention"
      title={
        clash.table
          ? tx('studio.later.clash.title', { a: clash.a, b: clash.b, table: clash.table })
          : tx('studio.later.clash.sharedTitle', { a: clash.a, b: clash.b, shared })
      }
    >
      <span>
        {tx(clash.table ? 'studio.later.clash.line' : 'studio.later.clash.sharedLine', {
          b: clash.b,
          a: clash.a,
        })}
      </span>
      <Row style={{ marginBlockStart: 'var(--space-2)' }}>
        <Button
          onClick={() => onAction?.('clash.wait')}
          disabled={!onAction}
          variant="secondary"
          size="sm"
        >
          {tx('studio.later.clash.wait', { b: clash.b })}
        </Button>
        <Button
          onClick={() =>
            onBoth ? onBoth(clash.b, t('studio.later.clash.both')) : onAction?.('clash.both')
          }
          disabled={!onBoth && !onAction}
          variant="ghost"
          size="sm"
        >
          {t('studio.later.clash.both')}
        </Button>
      </Row>
    </Banner>
  );
}

export function OneAtATime({ q }: { q: FirstQueue }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel title={t('studio.later.first.queue')}>
      <Steps
        items={[
          {
            state: 'now',
            title: tx('studio.later.first.merging', { id: q.merging }),
            detail: (
              <>
                <Mono>{`ape change ${q.merging} --check`}</Mono>, {t('studio.later.first.then')}{' '}
                <Mono>git merge --no-ff</Mono>
              </>
            ),
          },
          {
            state: 'next',
            title: t('studio.later.first.checksMain'),
            detail: t('studio.later.first.checksMainLine'),
          },
          ...(q.next
            ? [
                {
                  state: 'next',
                  title: tx('studio.later.first.next', { id: q.next }),
                  detail: t('studio.later.first.oneAtATime'),
                } as const,
              ]
            : []),
        ]}
      />
      {q.waiting && (
        <span style={small}>{tx('studio.later.first.waiting', { id: q.waiting })}</span>
      )}
    </Panel>
  );
}

function Branch({ w }: { w: Worktree }) {
  const t = useT();
  return (
    <span style={{ display: 'grid' }}>
      <Mono>{w.change}</Mono>
      <span style={small}>
        <Mono>{w.branch}</Mono>
      </span>
      {w.path && (
        <span style={small}>
          <Mono>{w.path}</Mono>
        </span>
      )}
      {w.kept && <span style={small}>{t(`studio.later.wt.kept.${w.kept}`)}</span>}
    </span>
  );
}

function FromMain({ w }: { w: Worktree }) {
  const t = useT();
  const { locale } = useLocale();
  if (w.merge === 'merged' && !w.dirty)
    return <span style={muted}>{t('studio.later.wt.merged')}</span>;
  return (
    <span style={small}>
      {w.merge === 'merged'
        ? t('studio.later.wt.merged')
        : t('studio.later.wt.aheadBehind', {
            ahead: formatNumber(locale, w.ahead),
            behind: formatNumber(locale, w.behind),
          })}
      {w.dirty ? ` · ${t('studio.later.wt.dirty')}` : ''}
      {typeof w.dirty === 'number' && w.dirty > 0 ? ` (${formatNumber(locale, w.dirty)})` : ''}
    </span>
  );
}

function MergeState({ w }: { w: Worktree }) {
  const t = useT();
  if (w.merge === 'unknown') return <Badge>{t('admin.status.unknown')}</Badge>;
  if (w.merge === 'conflict') {
    return (
      <Badge tone="attention" icon="triangle-alert">
        {t('studio.later.wt.conflict')}
      </Badge>
    );
  }
  return (
    <Badge tone="success" icon="check">
      {w.merge === 'merged' ? t('studio.later.wt.inMain') : t('studio.later.wt.clean')}
    </Badge>
  );
}

const row = (w: Worktree) => ({
  id: w.change,
  cells: [
    { v: w.change, el: <Branch w={w} /> },
    { v: w.ports ?? '', el: w.ports ? <Mono>{w.ports}</Mono> : null },
    { v: w.merge === 'merged' ? 'merged' : `${w.ahead}/${w.behind}`, el: <FromMain w={w} /> },
    { v: w.merge, el: <MergeState w={w} /> },
  ],
});

export function Worktrees({ list, where }: { list: readonly Worktree[]; where: string }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <Panel
      title={t('studio.later.wt.title')}
      action={
        <span style={small}>
          {t('studio.later.wt.count', { count: formatNumber(locale, list.length), where })}
        </span>
      }
    >
      <DataList
        label={t('studio.later.wt.title')}
        cols={[
          { k: t('studio.later.wt.change'), w: 'minmax(0,1.6fr)' },
          { k: t('studio.later.wt.ports'), w: 'minmax(0,1fr)' },
          { k: t('studio.later.wt.main'), w: 'minmax(0,1.2fr)' },
          { k: t('studio.later.wt.merge'), w: 'minmax(0,1.4fr)' },
        ]}
        rows={list.map(row)}
      />
      <span style={small}>
        {t('studio.later.wt.foot')} <D>git merge-tree</D>
      </span>
    </Panel>
  );
}

/** Worktrees that are no change's, read-only: `ape worktrees clean` removes the merged ones. */
export function OtherWorktrees({ list }: { list: readonly OtherWorktree[] }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.wt.others')}>
      <DataList
        label={t('studio.later.wt.others')}
        cols={[
          { k: t('studio.later.wt.branch'), w: 'minmax(0,1fr)' },
          { k: t('studio.later.wt.path'), w: 'minmax(0,2fr)' },
        ]}
        rows={list.map((w) => ({
          id: w.path,
          cells: [
            {
              v: w.branch ?? '',
              el: w.branch ? (
                <Mono>{w.branch}</Mono>
              ) : (
                <span style={muted}>{t('studio.later.wt.detached')}</span>
              ),
            },
            { v: w.path, el: <Mono>{w.path}</Mono> },
          ],
        }))}
      />
      <span style={small}>
        {t('studio.later.wt.othersFoot')} <D>ape worktrees clean</D>
      </span>
    </Panel>
  );
}
