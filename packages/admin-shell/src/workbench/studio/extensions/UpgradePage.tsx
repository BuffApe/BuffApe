// Upgrading BuffCore: a new BuffCore is a change like any other, opened when the release comes out.
// Its page shows what the release changes here, each extension's compatibility and its steps; the
// owner reads one line. A blocked extension holds the upgrade until it is updated or removed.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { D, Group, List, Mono, muted, Stack, small, strong, useTx } from '../work/parts.tsx';
import { Steps } from '../work/Steps.tsx';
import type { ExtItem, UpgradeSample } from './types.ts';

const FIT = {
  works: ['success', 'check'],
  update: ['neutral', 'refresh-cw'],
  blocked: ['error', 'x'],
} as const;

function Blocked({ up, out }: { up: UpgradeSample; out: boolean }) {
  const t = useT();
  const tx = useTx();
  const b = up.blocked;
  if (!b) return null;
  return (
    <>
      <span style={muted}>
        {out
          ? t('studio.later.up.removed')
          : tx('studio.later.up.blocked', {}, { to: up.to, fix: b.fixIn })}
      </span>
      <Group label={t('studio.later.up.what')}>
        <Button size="sm" variant={out ? 'secondary' : 'tonal'} aria-pressed={!out}>
          {t('studio.later.up.wait', { v: b.fixIn })}
        </Button>
        <Button size="sm" variant={out ? 'tonal' : 'secondary'} aria-pressed={out}>
          {t('studio.later.up.remove')}
        </Button>
      </Group>
    </>
  );
}

function Fit({ e, up }: { e: ExtItem; up: UpgradeSample }) {
  const t = useT();
  const tx = useTx();
  const fit = e.fit ?? 'works';
  const [tone, icon] = FIT[fit];
  const out = fit === 'blocked' && Boolean(up.blocked?.remove);
  return (
    <li
      style={{
        display: 'flex',
        gap: 'var(--space-3)',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
      }}
    >
      <span style={{ display: 'grid', gap: 'var(--space-1)', flex: '1 1 16rem', minWidth: 0 }}>
        <span>
          <strong style={strong}>
            <D>{e.name}</D>
          </strong>{' '}
          <Mono>{e.version}</Mono>
        </span>
        {fit === 'update' && (
          <span style={muted}>
            {tx('studio.later.up.updates', {}, { v: e.fitVersion ?? '', to: up.to })}
          </span>
        )}
        {fit === 'blocked' && <Blocked up={up} out={out} />}
      </span>
      {out ? (
        <Badge icon="x">{t('studio.later.up.removedHere')}</Badge>
      ) : (
        <Badge tone={tone} icon={icon}>
          {t(`studio.later.up.fit.${fit}`)}
        </Badge>
      )}
    </li>
  );
}

function Compat({ items, up }: { items: readonly ExtItem[]; up: UpgradeSample }) {
  return (
    <List gap="var(--space-4)">
      {items
        .filter((e) => e.added && e.fit)
        .map((e) => (
          <Fit key={e.id} e={e} up={up} />
        ))}
    </List>
  );
}

function OneLine({ up }: { up: UpgradeSample }) {
  const t = useT();
  const tx = useTx();
  const removing = Boolean(up.blocked?.remove);
  return (
    <Banner tone={removing ? 'success' : 'info'} title={t('studio.later.up.oneLine')}>
      <Stack gap="var(--space-1)">
        <span>
          {tx(
            removing ? 'studio.later.upgrade.lineRemove' : 'studio.later.upgrade.line',
            { change: up.change, waits: up.blocked?.id ?? '' },
            { version: up.to, to: up.blocked?.fixIn ?? '' },
          )}
        </span>
        <span style={small}>{t('studio.later.up.notice')}</span>
      </Stack>
    </Banner>
  );
}

function Notes({ up }: { up: UpgradeSample }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.up.changes', { to: up.to })}>
      <List gap="var(--space-3)">
        {up.notes.map((n) => (
          <li key={n} style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <span style={{ color: 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
              <Icon name="chevron-right" size="var(--icon-sm)" />
            </span>
            <span>
              <D>{n}</D>
            </span>
          </li>
        ))}
      </List>
    </Panel>
  );
}

export function UpgradePage({ up, items }: { up: UpgradeSample; items: readonly ExtItem[] }) {
  const t = useT();
  const tx = useTx();
  return (
    <Page
      crumbs={[t('studio.later.up.crumb')]}
      title={tx('studio.later.up.title', { change: up.change }, { to: up.to })}
      sub={t('studio.later.up.lead', { from: up.from, to: up.to })}
      actions={
        <Button variant="secondary" size="sm" icon="columns-3">
          {t('studio.later.up.board')}
        </Button>
      }
    >
      <Stack gap="var(--space-5)">
        <OneLine up={up} />
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(22rem,100%), 1fr))',
            alignItems: 'start',
          }}
        >
          <Panel title={t('studio.later.up.steps')}>
            <Steps
              items={up.steps.map((s) => ({
                state: s.state,
                title: t(`studio.later.up.step.${s.key}`),
                detail: t(`studio.later.up.step.${s.key}.line`),
              }))}
            />
          </Panel>
          <Notes up={up} />
        </div>
        <Panel
          title={t('studio.later.up.exts', { to: up.to })}
          action={<span style={small}>{t('studio.later.up.reviewed')}</span>}
        >
          <Compat items={items} up={up} />
        </Panel>
      </Stack>
    </Page>
  );
}
