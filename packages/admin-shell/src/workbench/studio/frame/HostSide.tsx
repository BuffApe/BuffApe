// A host's side panel beside the prototype: a column at its side on a wide screen; on a phone a tab
// named with the host's label, so the preview keeps the first screen instead of moving down.
import type { HostSubjects } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useState } from 'react';
import { Tabs } from '../../../components/Tabs.tsx';
import { usePlaces } from '../../app/places.ts';
import { usePrototypeNarrow } from './layout.ts';
import { Place } from './Place.tsx';

export function HostSide({
  subject,
  children,
}: {
  subject: HostSubjects['side:prototype'];
  children: ReactNode;
}) {
  const t = useT();
  const host = usePlaces();
  const narrow = usePrototypeNarrow();
  const [tab, setTab] = useState<'page' | 'host'>('page');
  const parts = host?.parts?.['side:prototype'];
  if (!parts?.length) return children;
  const side = <Place id="side:prototype" subject={subject} />;
  if (narrow) {
    const label =
      parts.find((part) => part.label)?.label ?? host?.rail?.label ?? t('host.place.side');
    return (
      <div
        data-host-side="tabs"
        style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', blockSize: '100%' }}
      >
        <Tabs
          tabs={[
            ['page', t('studio.frame.page.prototype')],
            ['host', label],
          ]}
          value={tab}
          onChange={setTab}
        />
        {/* Both stay mounted, so switching tabs never reloads the preview or the host's module. */}
        <div hidden={tab !== 'page'} style={{ display: tab === 'page' ? 'contents' : 'none' }}>
          {children}
        </div>
        <div
          role="tabpanel"
          hidden={tab !== 'host'}
          style={{ display: tab === 'host' ? 'block' : 'none', padding: 'var(--space-3)' }}
        >
          {side}
        </div>
      </div>
    );
  }
  return (
    <div
      data-host-side="beside"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 20rem)',
        gap: 'var(--space-4)',
        blockSize: '100%',
        paddingInlineEnd: 'var(--space-4)',
      }}
    >
      <div style={{ minBlockSize: 0, minInlineSize: 0, display: 'grid' }}>{children}</div>
      <aside style={{ paddingBlock: 'var(--space-4)', display: 'grid', alignContent: 'start' }}>
        {side}
      </aside>
    </div>
  );
}
