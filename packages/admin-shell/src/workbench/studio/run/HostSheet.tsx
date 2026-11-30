// Where it runs: on a person's own computer the way is their own server, which the dialog says they
// take on before anything technical. One card names what a host adds, and no more.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { panelSurface } from '../../../components/styles.ts';
import { Place } from '../frame/Place.tsx';
import { Cols, List, Mono, muted, Row, Stack, strong } from '../work/parts.tsx';

const TAKE_ON = ['machine', 'updates', 'backups', 'domain', 'noticing'] as const;
const HOST_ADDS = ['rail', 'tabs', 'side', 'records'] as const;

const card = {
  ...panelSurface,
  padding: 'var(--space-4)',
  display: 'grid',
  gap: 'var(--space-3)',
  alignContent: 'start',
} as const;

function Bullet({ icon, children }: { icon: IconName; children: string }) {
  return (
    <li style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={icon} size="var(--icon-sm)" />
      </span>
      <span style={muted}>{children}</span>
    </li>
  );
}

function OwnServer() {
  const t = useT();
  return (
    <article style={card}>
      <Row style={{ justifyContent: 'space-between' }}>
        <strong style={strong}>{t('studio.later.host.own')}</strong>
        <Chip tone="brand" size="sm">
          {t('studio.later.host.here')}
        </Chip>
      </Row>
      <p style={{ ...muted, color: 'var(--text-body)' }}>
        {t('studio.later.host.ownLine')} <Mono>ape server setup</Mono>.{' '}
        {t('studio.later.host.free')}
      </p>
      <strong style={{ ...strong, fontSize: 'var(--font-size-body-sm)' }}>
        {t('studio.later.host.take')}
      </strong>
      <List gap="var(--space-2)">
        {TAKE_ON.map((k) => (
          <Bullet key={k} icon="user">
            {t(`studio.later.host.take.${k}`)}
          </Bullet>
        ))}
      </List>
      <Row>
        <Button icon="layers">{t('studio.later.host.use')}</Button>
      </Row>
    </article>
  );
}

function AHost() {
  const t = useT();
  return (
    <article style={card}>
      <strong style={strong}>{t('studio.later.host.other')}</strong>
      <p style={muted}>{t('studio.later.host.otherLine')}</p>
      <List gap="var(--space-2)">
        {HOST_ADDS.map((k) => (
          <Bullet key={k} icon="check">
            {t(`studio.later.host.adds.${k}`)}
          </Bullet>
        ))}
      </List>
      <span style={muted}>{t('studio.later.host.none')}</span>
      <Place id="dialog:host" />
    </article>
  );
}

export function HostSheet({ version, onClose }: { version: string; onClose?: () => void }) {
  const t = useT();
  return (
    <Sheet title={t('studio.later.host.title')} onClose={onClose ?? (() => {})}>
      <Stack>
        <p style={muted}>{t('studio.later.host.lead', { version })}</p>
        <Cols min="17rem">
          <OwnServer />
          <AHost />
        </Cols>
      </Stack>
    </Sheet>
  );
}
