// Live's App tab: how the running app is doing, not how the business is. BuffCore's operations
// numbers, each extension's, and the owner's key numbers, read from production's rollups. A number
// that drops or spikes against its own normal becomes an issue; revenue stays in the admin console.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { DayBars } from '../../../components/DayBars.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { KV } from '../../../components/KV.tsx';
import { Metrics } from '../../../components/Metrics.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Place } from '../frame/Place.tsx';
import {
  D,
  Eyebrow,
  Foot,
  List,
  Mono,
  muted,
  Row,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import type { ExtNumber, KeyNumber, LiveSample, SeriesPoint } from './types.ts';

/** One bar a day; a release's version marks the day it went out. */
export function Series({ series }: { series: readonly SeriesPoint[] }) {
  const t = useT();
  const when = useWhen();
  const max = Math.max(0, ...series.map((p) => p.n));
  return (
    <DayBars
      label={t('studio.later.live.daily')}
      maxText={String(max)}
      bars={series.map((p) => ({
        key: p.d,
        value: p.n,
        day: p.rel ?? when.day(p.d),
        text: String(p.n),
        tick: Boolean(p.rel),
      }))}
    />
  );
}

function Key({ k }: { k: KeyNumber }) {
  const t = useT();
  return (
    <article
      aria-label={k.label}
      style={{ display: 'grid', gap: 'var(--space-2)', alignContent: 'start' }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <strong style={strong}>
          <D>{k.label}</D>
        </strong>
        {k.unusual && (
          <Badge tone="attention" icon="triangle-alert">
            {t(`studio.later.live.${k.unusual}`)}
          </Badge>
        )}
      </Row>
      <span>
        <span
          style={{
            fontSize: 'var(--font-size-title)',
            fontWeight: 'var(--weight-heading)',
            color: 'var(--text-strong)',
          }}
        >
          {k.n}
        </span>{' '}
        <span style={muted}>
          <D>{k.unit}</D>
        </span>
      </span>
      <Series series={k.series} />
      <span style={small}>
        <D>{k.normal}</D>
      </span>
    </article>
  );
}

function Unusual({ live, onIssues }: { live: LiveSample; onIssues?: () => void }) {
  const t = useT();
  const tx = useTx();
  const odd = live.unusual ?? [];
  if (!odd.length) return null;
  return (
    <Banner tone="attention" title={t('studio.later.live.unusualTitle', { count: odd.length })}>
      <Stack gap="var(--space-2)">
        {odd.map((u) => (
          <strong key={u.issue} style={strong}>
            {tx(`studio.later.live.odd.${u.key}`, { now: u.now, normal: u.normal })}
          </strong>
        ))}
        <span style={muted}>{t('studio.later.live.unusualFoot')}</span>
        <Row>
          <Button variant="secondary" size="sm" onClick={onIssues}>
            {t('studio.later.live.seeIssue')}
          </Button>
        </Row>
      </Stack>
    </Banner>
  );
}

function Tiles({ live }: { live: LiveSample }) {
  const t = useT();
  const tx = useTx();
  return (
    <Metrics
      label={t('studio.later.live.running')}
      items={live.tiles.map((x) => ({
        label: t(`studio.later.live.tile.${x.key}`),
        value: x.odd ? <span style={{ color: 'var(--attention-ink)' }}>{x.n}</span> : x.n,
        detail: tx(`studio.later.live.sub.${x.sub}`, x.facts ?? {}),
      }))}
    />
  );
}

function Keys({ live }: { live: LiveSample }) {
  const t = useT();
  return (
    <Stack>
      <Row style={{ justifyContent: 'space-between' }}>
        <Eyebrow>{t('studio.later.live.keys')}</Eyebrow>
        <Button variant="ghost" size="sm">
          {t('studio.later.live.change')}
        </Button>
      </Row>
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(18rem,100%), 1fr))',
        }}
      >
        {live.keys.map((k) => (
          <Key key={k.label} k={k} />
        ))}
      </div>
      <span style={small}>{t('studio.later.live.keysFoot')}</span>
    </Stack>
  );
}

function FromExtension({ x }: { x: ExtNumber }) {
  const t = useT();
  const tx = useTx();
  return (
    <li style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span>
        <strong style={strong}>
          <D>{x.name}</D>
        </strong>{' '}
        <span style={small}>{tx('studio.later.live.by', { by: x.by })}</span>
      </span>
      {x.waits ? (
        <span style={{ ...small, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}>
          <Icon name="clock" size="var(--icon-sm)" />
          {tx('studio.later.live.waits', { change: x.waits })}
        </span>
      ) : (
        <KV
          items={x.rows.map(([k, v]) => [t(`studio.later.live.num.${k}`), v] as const)}
          cols={Math.min(3, x.rows.length) || 1}
        />
      )}
    </li>
  );
}

function Cost({ live }: { live: LiveSample }) {
  const t = useT();
  const when = useWhen();
  const rows = live.costs.rows.map(
    (r) =>
      [
        t(`studio.later.cost.${r.key}`),
        <span key={r.key}>
          {r.amount}
          {r.host && (
            <>
              {' · '}
              <Mono>{r.host}</Mono>
            </>
          )}
          {r.doubled && ` · ${t('studio.later.cost.doubled')}`}
        </span>,
      ] as const,
  );
  return (
    <Panel
      title={t('studio.later.live.cost')}
      action={<span style={small}>{when.day(live.costs.month)}</span>}
    >
      <KV items={[...rows, [t('studio.later.live.total'), live.costs.total] as const]} />
      <Foot icon="info">{t('studio.later.live.costFoot')}</Foot>
      <Place id="costs.end" />
    </Panel>
  );
}

function Hit({ count, onIssues }: { count: number; onIssues?: () => void }) {
  const t = useT();
  return (
    <Panel
      title={t('studio.later.live.hit')}
      action={<Badge tone="brand">{t('studio.later.live.needYou', { count })}</Badge>}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={{ ...muted, flex: '1 1 18rem' }}>{t('studio.later.live.hitLine')}</span>
        <Button variant="secondary" size="sm" iconEnd="chevron-right" onClick={onIssues}>
          {t('studio.later.live.openIssues')}
        </Button>
      </Row>
    </Panel>
  );
}

export function LiveApp({ live, onIssues }: { live: LiveSample; onIssues?: () => void }) {
  const t = useT();
  return (
    <Stack gap="var(--space-5)">
      <Unusual live={live} onIssues={onIssues} />
      <Tiles live={live} />
      <Keys live={live} />
      <Panel title={t('studio.later.live.fromExt')}>
        <List gap="var(--space-4)">
          {live.extensions.map((x) => (
            <FromExtension key={x.name} x={x} />
          ))}
        </List>
      </Panel>
      <Foot icon="eye">{t('studio.later.live.watch')}</Foot>
      <Cost live={live} />
      <Hit count={live.needYou} onIssues={onIssues} />
    </Stack>
  );
}
