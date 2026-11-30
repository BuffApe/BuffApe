// The plan once building has started: where each change is, a change of direction drafted as a
// revision (what it changes in the plan, what it does to work already started), and the plan's
// history, each revision a commit with its reason.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Place } from '../frame/Place.tsx';
import {
  D,
  Foot,
  Group,
  List,
  Mono,
  muted,
  Row,
  Seal,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from './parts.tsx';
import type { BoardLane, Card, PlanHistory, Revision, WorkView } from './types.ts';

const KIND = { added: 'success', moved: 'neutral', changed: 'brand', dropped: 'error' } as const;
const PICKS = ['keep', 'pause', 'rework', 'drop'] as const;
const heading = { ...strong, margin: 0, fontSize: 'var(--font-size-body-sm)' } as const;

function Reason({ r }: { r: Revision }) {
  const tx = useTx();
  return (
    <figure style={{ margin: 0, display: 'grid', gap: 'var(--space-1)' }}>
      <blockquote
        style={{
          margin: 0,
          paddingInlineStart: 'var(--space-3)',
          borderInlineStart: 'var(--border-width-selected) solid var(--brand-solid)',
          fontSize: 'var(--font-size-body)',
          color: 'var(--text-strong)',
        }}
      >
        <D>{r.why}</D>
      </blockquote>
      <figcaption style={small}>{tx('studio.later.rev.caption', { by: r.by })}</figcaption>
    </figure>
  );
}

function PlanChanges({ list }: { list: Revision['plan'] }) {
  const t = useT();
  return (
    <Stack gap="var(--space-2)">
      <h3 style={heading}>{t('studio.later.rev.changes')}</h3>
      <List gap="var(--space-2)">
        {list.map((p) => (
          <li key={`${p.kind}${p.id}`}>
            <Row>
              <Badge tone={KIND[p.kind]}>{t(`studio.later.rev.kind.${p.kind}`)}</Badge>
              <Mono>{p.id}</Mono>
              <strong style={strong}>
                <D>{p.name}</D>
              </strong>
              <span style={muted}>
                <D>{p.detail}</D>
              </span>
            </Row>
          </li>
        ))}
      </List>
    </Stack>
  );
}

function Started({ w }: { w: Revision['started'][number] }) {
  const t = useT();
  return (
    <li style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={{ minWidth: 0 }}>
          <Mono>{w.id}</Mono>{' '}
          <strong style={strong}>
            <D>{w.name}</D>
          </strong>
          <br />
          <span style={small}>
            <D>{w.now}</D>
          </span>
        </span>
        <Group label={t('studio.later.rev.what', { id: w.id })}>
          {PICKS.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={p === w.pick ? 'tonal' : 'secondary'}
              aria-pressed={p === w.pick}
            >
              {t(`studio.later.rev.pick.${p}`)}
            </Button>
          ))}
        </Group>
      </Row>
      <span style={small}>
        <Chip tone="brand" icon="sparkles" size="sm">
          {t('studio.later.rev.recommended')}
        </Chip>{' '}
        <D>{w.cost}</D>
      </span>
    </li>
  );
}

function Approve({ r }: { r: Revision }) {
  const t = useT();
  const tx = useTx();
  return (
    <>
      <Row>
        <Chip icon="clock" size="sm">
          {r.paused ? t('studio.later.rev.mergesPaused') : t('studio.later.rev.mergesKeepGoing')}
        </Chip>
        <Button variant="ghost" size="sm">
          {r.paused ? t('studio.later.banner.resume') : t('studio.later.rev.pause')}
        </Button>
      </Row>
      <Row>
        <Button icon="shield-check">{tx('studio.later.rev.approve', {}, { v: r.v })}</Button>
        <Button variant="ghost">{t('studio.later.rev.discard')}</Button>
        <span style={small}>{t('studio.later.rev.always')}</span>
      </Row>
    </>
  );
}

function Draft({ r }: { r: Revision }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel
      title={
        <Row>
          <Badge tone="brand">{t('studio.later.rev.draft')}</Badge>
          {tx('studio.later.rev.title', { name: r.source }, { v: r.v })}
        </Row>
      }
      action={<Seal />}
    >
      <Stack gap="var(--space-5)">
        <Reason r={r} />
        <PlanChanges list={r.plan} />
        <Stack gap="var(--space-2)">
          <h3 style={heading}>{t('studio.later.rev.started')}</h3>
          <List gap="var(--space-4)">
            {r.started.map((w) => (
              <Started key={w.id} w={w} />
            ))}
          </List>
        </Stack>
        <Approve r={r} />
        <Place id="approve:plan" />
      </Stack>
    </Panel>
  );
}

function Change({ c }: { c: Card }) {
  const t = useT();
  return (
    <li style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <span>
        <Mono>{c.id}</Mono>{' '}
        <strong style={strong}>
          <D>{c.name}</D>
        </strong>
      </span>
      <Row>
        <Badge tone={c.col === 'done' ? 'success' : 'neutral'}>
          {c.live
            ? t('studio.later.card.live', { v: c.live })
            : c.paused
              ? t('studio.later.card.paused')
              : t(`studio.later.col.${c.col}`)}
        </Badge>
        {c.from && <span style={small}>{t(`studio.later.from.${c.from}`)}</span>}
      </Row>
    </li>
  );
}

function Milestone({ lane, cards }: { lane: BoardLane; cards: readonly Card[] }) {
  const t = useT();
  return (
    <Panel
      title={lane.label ? <D>{lane.label}</D> : t(`studio.later.lane.${lane.id}`)}
      action={<span style={small}>{cards.length}</span>}
    >
      <List gap="var(--space-3)">
        {cards.map((c) => (
          <Change key={c.id} c={c} />
        ))}
      </List>
    </Panel>
  );
}

function Milestones({ view }: { view: WorkView }) {
  const by = (lane: string) => view.cards.filter((c) => c.lane === lane);
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(16rem,100%), 1fr))',
      }}
    >
      {view.lanes
        .filter((l) => by(l.id).length)
        .map((l) => (
          <Milestone key={l.id} lane={l} cards={by(l.id)} />
        ))}
    </div>
  );
}

function History({ history }: { history: readonly PlanHistory[] }) {
  const t = useT();
  const tx = useTx();
  const when = useWhen();
  return (
    <Panel title={t('studio.later.rev.history')} action={<Mono>plan/roadmap.md</Mono>}>
      <List gap="var(--space-3)">
        {history.map((h) => (
          <li key={h.v} style={{ display: 'flex', gap: 'var(--space-3)' }}>
            <Mono>{h.v}</Mono>
            <span style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
              <span>
                <D>{h.what}</D>
              </span>
              <span style={small}>
                {when.day(h.day)} · <D>{h.by}</D> · <Mono>{h.commit}</Mono>
              </span>
            </span>
          </li>
        ))}
      </List>
      <Foot icon="file-text">{tx('studio.later.rev.historyFoot')}</Foot>
    </Panel>
  );
}

export function RevisionPage({
  view,
  revision,
  history,
  v,
}: {
  view: WorkView;
  revision: Revision;
  history: readonly PlanHistory[];
  /** The plan's version now. */
  v: string;
}) {
  const t = useT();
  return (
    <Page
      crumbs={[t('studio.later.rev.crumb', { v })]}
      title={t('studio.later.rev.page', {
        count: view.cards.filter((c) => c.lane !== 'hotfix').length,
      })}
      sub={t('studio.later.rev.lead')}
    >
      <Stack gap="var(--space-5)">
        <Draft r={revision} />
        <Milestones view={view} />
        <History history={history} />
      </Stack>
    </Page>
  );
}
