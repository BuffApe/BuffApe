// Extensions, one of the product's places: what is in the product (each one's reviewed version,
// updates and where it sends people's data) and the library, where every extension says what was
// reviewed and when. Adding or updating one is a change; an extension's own page is in
// ExtensionPage.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { panelSurface } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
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
import type { ExtensionsSample, ExtItem } from './types.ts';

function Update({ e }: { e: ExtItem }) {
  const t = useT();
  const tx = useTx();
  const u = e.update;
  if (!u) return null;
  if (u.change) {
    return (
      <span style={{ ...small, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}>
        <Icon name="git-branch" size="var(--icon-sm)" />
        {tx('studio.later.ext.updateMade', { change: u.change }, { v: u.v })}
      </span>
    );
  }
  if (u.kind === 'wait') {
    return (
      <span style={{ ...small, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}>
        <Icon name="clock" size="var(--icon-sm)" />
        {t('studio.later.ext.wait', { v: u.v })}
      </span>
    );
  }
  return (
    <Banner
      tone="attention"
      title={t('studio.later.ext.security', { v: u.v })}
      action={
        <Button variant="secondary" size="sm">
          {t('studio.later.ext.updateIt')}
        </Button>
      }
    >
      {t('studio.later.ext.securityLine')}
    </Banner>
  );
}

function Row_({ e }: { e: ExtItem }) {
  const t = useT();
  const when = useWhen();
  return (
    <li style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
        <Icon name="layers" />
      </span>
      <Stack gap="var(--space-1)">
        <Row>
          <strong style={strong}>
            <D>{e.name}</D>
          </strong>
          <span style={small}>{t('studio.later.ext.by', { by: e.by })}</span>
          {e.tried && <Badge>{t('studio.later.ext.protoOnly')}</Badge>}
        </Row>
        <span style={small}>
          {t('studio.later.ext.reviewed', { v: e.version, day: when.day(e.reviewed) })} ·{' '}
          {e.places.length
            ? t('studio.later.ext.sendsTo', { to: e.places.map((p) => p.to).join(', ') })
            : t('studio.later.ext.keeps')}
        </span>
        <Update e={e} />
      </Stack>
    </li>
  );
}

function DataPlaces({ s }: { s: ExtensionsSample }) {
  const t = useT();
  const when = useWhen();
  const places = s.items
    .filter((e) => e.added)
    .flatMap((e) => e.places.map((p) => ({ ...p, ext: e.name })));
  return (
    <Panel
      title={t('studio.later.ext.dataGoes')}
      action={<Seal>{t('studio.later.ext.newYou')}</Seal>}
    >
      {places.length ? (
        <List gap="var(--space-3)">
          {places.map((p) => (
            <li key={p.host}>
              <strong style={strong}>
                <D>{p.to}</D>
              </strong>{' '}
              <Mono>{p.host}</Mono>
              <br />
              <span style={muted}>
                <D>{p.what}</D> · {p.ext}
                {p.approved &&
                  ` · ${t('studio.later.ext.approvedOn', { day: when.day(p.approved) })}`}
              </span>
            </li>
          ))}
        </List>
      ) : (
        <p style={muted}>{t('studio.later.ext.nowhere')}</p>
      )}
      <Foot icon="file-text">{t('studio.later.ext.recorded')}</Foot>
    </Panel>
  );
}

function InProduct({ s }: { s: ExtensionsSample }) {
  const t = useT();
  const on = s.items.filter((e) => e.added);
  return (
    <Stack gap="var(--space-5)">
      <Panel
        title={t('studio.later.ext.inProduct', { count: on.length, name: s.product })}
        action={<span style={small}>{t('studio.later.ext.cost')}</span>}
      >
        <List gap="var(--space-4)">
          {on.map((e) => (
            <Row_ key={e.id} e={e} />
          ))}
        </List>
        <Foot icon={s.sharing ? 'eye' : 'lock'}>
          {t(s.sharing ? 'studio.later.ext.shareOn' : 'studio.later.ext.shareOff')}{' '}
          <Button variant="ghost" size="sm">
            {t(s.sharing ? 'studio.later.ext.stop' : 'studio.later.ext.again')}
          </Button>
        </Foot>
      </Panel>
      <DataPlaces s={s} />
    </Stack>
  );
}

function Card({ e, why }: { e: ExtItem; why?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const when = useWhen();
  return (
    <article
      style={{
        ...panelSurface,
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-2)',
        alignContent: 'start',
      }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <strong style={strong}>
          <D>{e.name}</D>
        </strong>
        {e.added && (
          <Badge tone="success" icon="check">
            {t('studio.later.ext.in')}
          </Badge>
        )}
      </Row>
      <span style={muted}>
        <D>{why ?? e.why}</D>
      </span>
      <span style={small}>
        {t('studio.later.ext.by', { by: e.by })} ·{' '}
        {e.price ? <D>{e.price}</D> : t('studio.later.ext.free')}
      </span>
      <span style={small}>
        {t('studio.later.ext.reviewed', { v: e.version, day: when.day(e.reviewed) })} ·{' '}
        {t('studio.later.ext.runs', { count: formatNumber(locale, e.runs) })} ·{' '}
        {t('studio.later.ext.updated', { day: when.day(e.last) })}
      </span>
      {!e.added && <Mono>{`ape add @buffcore/${e.id}`}</Mono>}
    </article>
  );
}

function Library({ s }: { s: ExtensionsSample }) {
  const t = useT();
  const picks = s.suggested
    .map((x) => ({ x, e: s.items.find((e) => e.id === x.id) }))
    .filter((p) => p.e && !p.e.added);
  return (
    <Stack gap="var(--space-5)">
      {picks.length > 0 && (
        <Stack gap="var(--space-2)">
          <Eyebrow>{t('studio.later.ext.suggested', { name: s.product })}</Eyebrow>
          <div
            style={{
              display: 'grid',
              gap: 'var(--space-4)',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(18rem,100%), 1fr))',
            }}
          >
            {picks.map((p) => p.e && <Card key={p.x.id} e={p.e} why={p.x.why} />)}
          </div>
        </Stack>
      )}
      <Stack gap="var(--space-2)">
        <Eyebrow>{t('studio.later.ext.all', { count: s.items.length })}</Eyebrow>
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(18rem,100%), 1fr))',
          }}
        >
          {s.items.map((e) => (
            <Card key={e.id} e={e} />
          ))}
        </div>
      </Stack>
      <Banner
        tone="info"
        icon="sparkles"
        title={t('studio.later.ext.make')}
        action={
          <Button variant="secondary" size="sm">
            {t('studio.later.ext.makeBtn')}
          </Button>
        }
      >
        {t('studio.later.ext.makeLine')}
      </Banner>
    </Stack>
  );
}

export function ExtensionsPage({ ext, tab }: { ext: ExtensionsSample; tab: 'in' | 'lib' }) {
  const t = useT();
  return (
    <Page
      crumbs={[ext.product]}
      title={t('studio.frame.page.extensions')}
      sub={t('studio.later.ext.lead')}
    >
      <Stack gap="var(--space-5)">
        <Tabs
          label={t('studio.frame.page.extensions')}
          value={tab}
          onChange={() => {}}
          tabs={[
            ['in', t('studio.later.ext.tab.in', { name: ext.product })],
            ['lib', t('studio.later.ext.tab.lib')],
          ]}
        />
        {tab === 'in' ? <InProduct s={ext} /> : <Library s={ext} />}
      </Stack>
    </Page>
  );
}
