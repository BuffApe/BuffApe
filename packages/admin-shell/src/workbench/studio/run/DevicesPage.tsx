// Test devices: where the person tries the app while it is built, as mobile, tablet and desktop. What
// people really use is in Live, Devices.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { panelSurface } from '../../../components/styles.ts';
import { CommandRow } from '../../CommandRow.tsx';
import type { Runs } from '../../types.ts';
import { useMachine } from '../frame/machine.ts';
import { Place } from '../frame/Place.tsx';
import { D, Item, Mono, Rows, Stack, small } from '../work/parts.tsx';
import type { DeviceRow, DevicesSample } from './types.ts';

/** A QR code's look, seeded: three finder squares and a pattern. It stands for a code; it is not one. */
function Qr({ label }: { label: string }) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const finder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17);
  const cells: { x: number; y: number }[] = [];
  for (let y = 0; y < 25; y++) {
    for (let x = 0; x < 25; x++) {
      if (finder(x, y)) {
        const fx = x > 17 ? x - 18 : x;
        const fy = y > 17 ? y - 18 : y;
        const ring =
          fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx > 1 && fx < 5 && fy > 1 && fy < 5);
        if (ring) cells.push({ x, y });
      } else if (rnd() > 0.52) cells.push({ x, y });
    }
  }
  return (
    <svg
      viewBox="-2 -2 29 29"
      role="img"
      aria-label={label}
      style={{
        width: '9rem',
        height: '9rem',
        flex: 'none',
        borderRadius: 'var(--radius-control)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
      }}
    >
      <rect x="-2" y="-2" width="29" height="29" fill="var(--surface-panel)" />
      <g fill="var(--text-strong)">
        {cells.map((c) => (
          <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width="1" height="1" />
        ))}
      </g>
    </svg>
  );
}

const CLASS_ICON = { mobile: 'smartphone', tablet: 'smartphone', desktop: 'monitor' } as const;

function Now({ lan, where }: { lan: string; where: string }) {
  const t = useT();
  return (
    <section
      style={{
        ...panelSurface,
        display: 'flex',
        gap: 'var(--space-5)',
        padding: 'var(--space-4)',
        flexWrap: 'wrap',
        alignItems: 'center',
      }}
    >
      <Qr label={t('studio.later.devices.qr')} />
      <Stack gap="var(--space-2)" style={{ flex: '1 1 18rem' }}>
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontSize: 'var(--font-size-body)',
            color: 'var(--text-strong)',
          }}
        >
          {t('studio.later.devices.now')}
        </h2>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>
          {t('studio.later.devices.nowLine', { where })} <Mono>{lan}</Mono>.
        </p>
        <span style={small}>{t('studio.later.devices.nowFoot')}</span>
      </Stack>
    </section>
  );
}

function DeviceItem({
  r,
  runs,
  onRun,
  onAction,
}: {
  r: DeviceRow;
  runs?: Runs;
  onRun?: (id: string) => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const line = t(`studio.later.devices.line.${r.key}`);
  if (r.target)
    return (
      <CommandRow
        label={t(`workbench.builds.${r.target}`)}
        help={t(`workbench.builds.${r.target}Help`)}
        command={`ape build ${r.target}`}
        action={t('workbench.builds.run')}
        run={runs?.[`build:${r.target}`]}
        onRun={() => onRun?.(`build:${r.target}`)}
      />
    );
  return (
    <Item
      title={t(`studio.later.devices.row.${r.key}`)}
      line={
        r.found ? (
          <>
            <D>{r.found}</D> · {line}
          </>
        ) : (
          line
        )
      }
      end={
        r.act ? (
          <Button
            onClick={() => onAction?.(`devices.act.${r.act}`)}
            disabled={!onAction}
            variant="secondary"
            size="sm"
          >
            {t(`studio.later.devices.act.${r.act}`)}
          </Button>
        ) : (
          <Badge>{t('studio.later.devices.notHere')}</Badge>
        )
      }
    />
  );
}

function ClassPanel({
  c,
  runs,
  onRun,
  onAction,
}: {
  c: DevicesSample['classes'][number];
  runs?: Runs;
  onRun?: (id: string) => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Panel
      title={
        <span style={{ display: 'inline-flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          <Icon name={CLASS_ICON[c.id]} />
          {t(`studio.later.devices.${c.id}`)}
        </span>
      }
    >
      <Rows>
        {c.rows.map((r) => (
          <DeviceItem onAction={onAction} key={r.key} r={r} runs={runs} onRun={onRun} />
        ))}
      </Rows>
    </Panel>
  );
}

export function DevicesPage({
  devices,
  machine,
  onRun,
  onPrototype,
  onAction,
}: {
  devices: DevicesSample;
  machine?: string;
  onRun?: (id: string) => void;
  onPrototype?: () => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const here = useMachine({ machine });
  return (
    <Page
      crumbs={[here.name]}
      title={t('studio.frame.page.devices')}
      sub={t('studio.later.devices.lead')}
      actions={
        <Button
          disabled={!onPrototype}
          variant="secondary"
          size="sm"
          icon="mouse-pointer"
          onClick={onPrototype}
        >
          {t('studio.later.devices.prototype')}
        </Button>
      }
    >
      <Place id="tabs:devices" />
      <Stack>
        <Banner tone="info">{t('studio.later.devices.proto')}</Banner>
        {devices.runs ? <Badge status="unknown" /> : <Now lan={devices.lan} where={here.short} />}
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(20rem,100%), 1fr))',
            alignItems: 'start',
          }}
        >
          {devices.classes.map((c) => (
            <ClassPanel onAction={onAction} key={c.id} c={c} runs={devices.runs} onRun={onRun} />
          ))}
        </div>
        {!devices.runs && <Invite onAction={onAction} />}
      </Stack>
    </Page>
  );
}

function Invite({ onAction }: { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Panel>
      <Rows>
        <Item
          icon="users"
          title={t('studio.later.devices.testers')}
          line={t('studio.later.devices.testersLine')}
          end={
            <Button
              onClick={() => onAction?.('devices.invite')}
              disabled={!onAction}
              variant="secondary"
              size="sm"
            >
              {t('studio.later.devices.invite')}
            </Button>
          }
        />
      </Rows>
    </Panel>
  );
}
