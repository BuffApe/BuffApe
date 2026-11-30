// Live: how the running app is doing, in three tabs: the app, the servers the person runs, and the
// devices people use. How it runs, not how the business does; the business is in its admin console.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { Place } from '../frame/Place.tsx';
import { Stack, useTx, useWhen } from '../work/parts.tsx';
import { LiveApp } from './LiveApp.tsx';
import { LiveDevices } from './LiveDevices.tsx';
import { LiveServers } from './LiveServers.tsx';
import type { LiveSample, ServerStatus, UsageSample } from './types.ts';

export type LiveTab = 'app' | 'servers' | 'devices';

function Health({ hurting }: { hurting?: boolean }) {
  const t = useT();
  return (
    <>
      {hurting ? (
        <Badge tone="error" icon="triangle-alert">
          {t('studio.later.hurting')}
        </Badge>
      ) : (
        <Badge status="healthy">{t('studio.later.live.health')}</Badge>
      )}
      <Button variant="secondary" size="sm" icon="monitor">
        {t('studio.later.live.console')}
      </Button>
    </>
  );
}

function LiveTabs({ tab }: { tab: LiveTab }) {
  const t = useT();
  return (
    <Tabs
      label={t('studio.frame.place.live')}
      value={tab}
      onChange={() => {}}
      tabs={[
        ['app', t('studio.later.live.tab.app')],
        ['servers', t('studio.later.live.tab.servers')],
        ['devices', t('studio.later.live.tab.devices')],
      ]}
    />
  );
}

export function LivePage({
  live,
  tab,
  servers,
  usage,
}: {
  live: LiveSample;
  tab: LiveTab;
  servers: readonly ServerStatus[];
  usage: UsageSample;
}) {
  const t = useT();
  const tx = useTx();
  const when = useWhen();
  const lead = tx(
    'studio.later.live.lead',
    { host: live.host },
    { v: live.version, from: when.day(live.week[0]), to: when.day(live.week[1]) },
  );
  return (
    <Page
      crumbs={[t('studio.frame.place.live')]}
      title={
        live.hurting
          ? t('studio.later.live.hurting', { v: live.version })
          : t('studio.later.live.up', { at: live.at })
      }
      sub={lead}
      actions={<Health hurting={live.hurting} />}
    >
      <Stack gap="var(--space-5)">
        <LiveTabs tab={tab} />
        <Place id="tabs:live" />
        {tab === 'app' && <LiveApp live={live} />}
        {tab === 'servers' && <LiveServers servers={servers} />}
        {tab === 'devices' && <LiveDevices usage={usage} />}
      </Stack>
    </Page>
  );
}
