// An account's Devices tab: its devices in profile mode, the profiles each may act as, when it was
// paired and last seen, and removing one (asking first). A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { bodyText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import { caption, stack, TabBody } from './parts.tsx';
import type { DeviceRow } from './types.ts';

export interface DevicesViewProps {
  devices: readonly DeviceRow[];
  onRemove: (device: DeviceRow) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The question asked before removing one. */
  overlay?: ReactNode;
}

export function DevicesView({ devices, onRemove, notice, state, overlay }: DevicesViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <TabBody sub={t('admin.devices.sub')} notice={notice} overlay={overlay}>
      {state ?? (
        <DataList
          label={t('admin.devices.listLabel')}
          cols={[
            { k: t('admin.devices.cols.device'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.devices.cols.profiles'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.devices.cols.paired'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.devices.cols.lastSeen'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.devices.cols.action'), w: 'minmax(0,0.9fr)', end: true },
          ]}
          rows={devices.map((d) => ({
            id: d.id,
            cells: [
              { v: d.name },
              {
                v: f.list(d.profiles),
                el: <span style={{ ...bodyText, whiteSpace: 'normal' }}>{f.list(d.profiles)}</span>,
              },
              {
                v: d.pairedAt,
                el: (
                  <span style={stack}>
                    <span>{f.dateTime(d.pairedAt)}</span>
                    <span style={caption}>{t('admin.devices.pairedBy', { name: d.pairedBy })}</span>
                  </span>
                ),
              },
              d.lastSeenAt
                ? { v: f.dateTime(d.lastSeenAt), sort: d.lastSeenAt }
                : { v: '', el: <span style={caption}>{t('admin.devices.notUsed')}</span> },
              {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="log-out"
                    aria-label={t('admin.devices.removeNamed', { name: d.name })}
                    onClick={() => onRemove(d)}
                  >
                    {t('admin.devices.remove')}
                  </Button>
                ),
              },
            ],
          }))}
          empty={t('admin.devices.empty')}
        />
      )}
    </TabBody>
  );
}
