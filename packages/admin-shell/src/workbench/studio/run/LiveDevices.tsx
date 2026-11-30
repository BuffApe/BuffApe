// Live, Devices: where people use the app, by mobile, tablet and desktop, which app versions the
// store apps run and how each does. From the app's own session and crash events: counts only, a
// random device ID, never a person.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { Meter } from '../../../components/Meter.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { panelSurface } from '../../../components/styles.ts';
import {
  D,
  Eyebrow,
  Foot,
  Item,
  List,
  Mono,
  muted,
  Row,
  Rows,
  Stack,
  small,
  strong,
  useWhen,
} from '../work/parts.tsx';
import type { UsageClass, UsageSample } from './types.ts';

const ICON = { mobile: 'smartphone', tablet: 'smartphone', desktop: 'monitor' } as const;

const bigNumber = {
  fontSize: 'var(--font-size-heading-3)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
} as const;

function System({ name, share }: { name: string; share: number }) {
  const t = useT();
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: '6rem minmax(0,1fr) 2.5rem',
        gap: 'var(--space-2)',
        alignItems: 'center',
      }}
    >
      <span style={small}>
        <D>{name}</D>
      </span>
      <Meter value={share} max={100} label={t('studio.later.use.share', { name, share })} />
      <span style={{ ...small, textAlign: 'end' }}>{share}%</span>
    </li>
  );
}

function ClassCard({ c }: { c: UsageClass }) {
  const t = useT();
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
        <strong style={{ ...strong, display: 'inline-flex', gap: 'var(--space-2)' }}>
          <Icon name={ICON[c.id]} />
          {t(`studio.later.devices.${c.id}`)}
        </strong>
        <span style={bigNumber}>{c.share}%</span>
      </Row>
      <span style={muted}>{t(`studio.later.use.how.${c.id}`)}</span>
      <List gap="var(--space-1)">
        {c.systems.map(([name, share]) => (
          <System key={name} name={name} share={share} />
        ))}
      </List>
      <span style={small}>{t('studio.later.use.opens', { load: c.load })}</span>
    </article>
  );
}

function Classes({ usage }: { usage: UsageSample }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <Stack gap="var(--space-3)">
      <Row style={{ justifyContent: 'space-between' }}>
        <Eyebrow>{t('studio.later.use.where')}</Eyebrow>
        <span style={small}>
          {t('studio.later.use.visits', { visits: formatNumber(locale, usage.visits) })}
        </span>
      </Row>
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(16rem,100%), 1fr))',
        }}
      >
        {usage.classes.map((c) => (
          <ClassCard key={c.id} c={c} />
        ))}
      </div>
    </Stack>
  );
}

function Version({ v }: { v: UsageSample['versions'][number] }) {
  const t = useT();
  const when = useWhen();
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: '4rem minmax(6rem,1fr) 3rem',
        gap: 'var(--space-3)',
        alignItems: 'center',
      }}
    >
      <Mono>{v.v}</Mono>
      <Meter
        value={v.share}
        max={100}
        label={t('studio.later.use.versionShare', { v: v.v, share: v.share })}
      />
      <span style={{ ...small, textAlign: 'end' }}>{v.share}%</span>
      <span style={{ gridColumn: '1 / -1', ...small }}>
        <strong style={strong}>{v.crashFree}</strong> {t('studio.later.use.crashFree')} ·{' '}
        {t('studio.later.use.since', { day: when.day(v.since) })}
        {v.issue && (
          <>
            {' · '}
            <D>{v.issue}</D>
          </>
        )}
      </span>
    </li>
  );
}

function Versions({ usage }: { usage: UsageSample }) {
  const t = useT();
  return (
    <Stack gap="var(--space-3)">
      <Eyebrow>{t('studio.later.use.versions')}</Eyebrow>
      <List gap="var(--space-3)">
        {usage.versions.map((v) => (
          <Version key={v.v} v={v} />
        ))}
      </List>
      <Foot>{t('studio.later.use.guard', { min: usage.minimum })}</Foot>
    </Stack>
  );
}

function Stores({ usage }: { usage: UsageSample }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.use.stores')}>
      <Rows>
        {usage.stores.map((s) => (
          <Item
            key={s.id}
            icon="smartphone"
            title={t(`studio.later.store.${s.id}`)}
            line={`${t(`studio.later.store.${s.id}.where`)} · ${t('studio.later.rels.liveIs', { v: s.live })}${s.next ? ` · ${t('studio.later.rels.storeNext', { v: s.next })}` : ''}`}
          />
        ))}
      </Rows>
    </Panel>
  );
}

export function LiveDevices({ usage }: { usage: UsageSample }) {
  return (
    <Stack gap="var(--space-5)">
      <Classes usage={usage} />
      <Versions usage={usage} />
      <Stores usage={usage} />
    </Stack>
  );
}
