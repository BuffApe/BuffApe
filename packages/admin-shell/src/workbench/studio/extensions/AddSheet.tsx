// Adding an extension: adding is a change, and the only approvals are the two that are always the
// person's, money and people's data going somewhere new. A free one that keeps everything inside
// needs neither.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Place as HostPlace } from '../frame/Place.tsx';
import { D, Foot, List, Mono, muted, Row, Seal, Stack, strong, useTx } from '../work/parts.tsx';
import type { AddSample, ExtItem, Place } from './types.ts';

function Ask({ icon, children }: { icon: 'credit-card' | 'send'; children: ReactNode }) {
  return (
    <li style={{ display: 'flex', gap: 'var(--space-3)' }}>
      <Icon name={icon} />
      <span>{children}</span>
    </li>
  );
}

/** What only the person approves: a price, and each new place their people's data goes. */
function Asks({ ext, fresh }: { ext: ExtItem; fresh: readonly Place[] }) {
  const t = useT();
  const tx = useTx();
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        padding: 'var(--space-4)',
        background: 'var(--brand-tint)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <Row>
        <Seal>{t('studio.later.add.only')}</Seal>
      </Row>
      <List gap="var(--space-3)">
        {ext.price && (
          <Ask icon="credit-card">
            <strong style={strong}>{t('studio.later.add.money')}</strong> <D>{ext.price}</D>
            <HostPlace id="approve:money" />
          </Ask>
        )}
        {fresh.map((p) => (
          <Ask key={p.host} icon="send">
            <strong style={strong}>{t('studio.later.add.data')}</strong>{' '}
            {tx('studio.later.add.dataLine', { what: p.what, to: p.to, host: p.host })}
            <HostPlace id="approve:data" />
          </Ask>
        ))}
      </List>
    </div>
  );
}

export function AddSheet({
  ext,
  add,
  onClose,
}: {
  ext: ExtItem;
  add: AddSample;
  onClose?: () => void;
}) {
  const t = useT();
  const tx = useTx();
  const fresh = ext.places.filter((p) => !p.approved);
  const asks = (ext.price ? 1 : 0) + fresh.length;
  return (
    <Sheet
      title={t('studio.later.add.title')}
      onClose={onClose ?? (() => {})}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('studio.later.add.notNow')}
          </Button>
          <Button variant="secondary">{t('studio.later.add.tryFirst')}</Button>
          <Button>{t(asks > 1 ? 'studio.later.add.both' : 'studio.later.add.one')}</Button>
        </>
      }
    >
      <Stack>
        <p style={{ ...muted, color: 'var(--text-body)' }}>
          {tx('studio.later.add.lead', { change: add.change, name: ext.name })}{' '}
          <Mono>{add.command}</Mono> {t('studio.later.add.leadEnd')}
        </p>
        {asks > 0 ? (
          <Asks ext={ext} fresh={fresh} />
        ) : (
          <p style={muted}>{t('studio.later.add.none')}</p>
        )}
        <Foot icon="file-text">{t('studio.later.add.recorded')}</Foot>
      </Stack>
    </Sheet>
  );
}
