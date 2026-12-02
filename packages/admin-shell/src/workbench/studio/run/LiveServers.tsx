// Live, Servers: each server's own Status, read with a read-only key. The person runs these
// servers: the workbench shows what each one reports while it is open, and every action on
// production is theirs.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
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
  Seal,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import type { ServerStatus } from './types.ts';

function Processes({ v }: { v: ServerStatus }) {
  const t = useT();
  return (
    <Stack gap="var(--space-2)">
      <Eyebrow>{t('studio.later.srv.processes')}</Eyebrow>
      <List gap="var(--space-2)">
        {v.processes.map((p) => (
          <li key={p.name} style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            <Badge status="healthy">{t('studio.later.srv.running')}</Badge>
            <strong style={strong}>
              <D>{p.name}</D>
            </strong>
            <span style={{ ...small, marginInlineStart: 'auto' }}>
              {'restarts' in p.detail ? (
                t('studio.later.srv.restarts', { count: p.detail.restarts })
              ) : 'files' in p.detail ? (
                t('studio.later.srv.files')
              ) : (
                <D>{p.detail.size}</D>
              )}
            </span>
          </li>
        ))}
      </List>
    </Stack>
  );
}

function Upkeep({ v }: { v: ServerStatus }) {
  const t = useT();
  const when = useWhen();
  const updates =
    v.updates === 'upToDate'
      ? t('studio.later.srv.up.ok')
      : 'reboot' in v.updates
        ? t('studio.later.srv.up.reboot', { days: v.updates.reboot })
        : t('studio.later.srv.up.rebooted', { seconds: v.updates.rebooted });
  const last = t('studio.later.srv.backupLast', {
    time: when.time(v.backups.at),
    size: v.backups.size,
  });
  return (
    <Stack gap="var(--space-2)">
      <Eyebrow>{t('studio.later.srv.upkeep')}</Eyebrow>
      <KV
        items={[
          [
            t('studio.later.srv.backups'),
            <span key="b">
              {last}
              <br />
              <span style={small}>{t(`studio.later.srv.test.${v.backups.test}`)}</span>
            </span>,
          ],
          [t('studio.later.srv.cert'), t('studio.later.srv.certLeft', { days: v.certDays })],
          [
            t('studio.later.srv.updates'),
            <span key="u" style={v.needsReboot ? { color: 'var(--attention-ink)' } : undefined}>
              {updates}
            </span>,
          ],
        ]}
      />
    </Stack>
  );
}

function Status({ v }: { v: ServerStatus }) {
  const t = useT();
  return (
    <Stack gap="var(--space-4)">
      <Metrics
        label={t('studio.later.srv.numbers')}
        items={v.numbers.map((x) => ({
          label: t(`studio.later.srv.num.${x.key}`),
          value: x.n,
          detail: t(`studio.later.srv.sub.${x.sub}`, x.facts ?? {}),
        }))}
      />
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-5)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(16rem,100%), 1fr))',
        }}
      >
        <Processes v={v} />
        <Upkeep v={v} />
      </div>
    </Stack>
  );
}

function Actions({ v }: { v: ServerStatus }) {
  const t = useT();
  return (
    <Row>
      {v.needsReboot && (
        <Button size="sm" icon="power">
          {t('studio.later.srv.reboot')}
        </Button>
      )}
      <Button variant="secondary" size="sm">
        {t('studio.later.srv.maintenance')}
      </Button>
      <Button variant="ghost" size="sm" icon="undo-2">
        {t('studio.later.srv.restore')}
      </Button>
      {v.id === 'prod' && <Seal>{t('studio.later.srv.yours')}</Seal>}
    </Row>
  );
}

function Server({ v }: { v: ServerStatus }) {
  const t = useT();
  const tx = useTx();
  const when = useWhen();
  return (
    <Panel
      title={
        <Row>
          <Icon name="circle-check" />
          {v.name} <Mono>{v.host}</Mono>
        </Row>
      }
      action={
        <Row>
          <Badge icon="user">{t('studio.later.srv.youRun')}</Badge>
          <Badge>
            <Mono>{v.version}</Mono>
          </Badge>
        </Row>
      }
    >
      <span style={muted}>
        <D>{v.at}</D> · {t('studio.later.srv.size', v.size)}
      </span>
      {v.off ? (
        <Banner
          tone="info"
          title={tx('studio.later.srv.off', { host: v.host }, { time: when.time(v.since ?? '') })}
        >
          {t('studio.later.srv.offLine')} {tx('studio.later.srv.last', { version: v.version })}
        </Banner>
      ) : (
        <>
          <Status v={v} />
          <Actions v={v} />
        </>
      )}
      <Foot>
        {t(v.off ? 'studio.later.srv.readThen' : 'studio.later.srv.read')}{' '}
        <Mono>{`ssh ${v.host} sudo docker compose logs`}</Mono>
      </Foot>
      <Place id="card:server" passed={v} subject={v} />
    </Panel>
  );
}

export function LiveServers({ servers }: { servers: readonly ServerStatus[] }) {
  const t = useT();
  return (
    <Stack gap="var(--space-5)">
      <Row style={{ justifyContent: 'space-between' }}>
        <p style={{ ...muted, flex: '1 1 24rem' }}>{t('studio.later.srv.lead')}</p>
        <Button variant="secondary" size="sm" icon="plus">
          {t('studio.later.srv.add')}
        </Button>
      </Row>
      {servers.map((v) => (
        <Server key={v.id} v={v} />
      ))}
    </Stack>
  );
}
