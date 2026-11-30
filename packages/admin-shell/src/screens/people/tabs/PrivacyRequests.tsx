// The account's exports and deletions, newest first: what was asked and about whom, who asked
// and when, where it stands, and what can be done with it now (download a ready export, cancel a
// held deletion, try a failed export again).
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import type { IconName } from '../../../components/icons.ts';
import type { Tone } from '../../../components/tone.ts';
import { useFormat } from '../../../hooks.ts';
import { caption, stack } from './parts.tsx';
import type { PrivacyRequestRow, PrivacyStatus } from './types.ts';

export interface PrivacyRequestsProps {
  requests: readonly PrivacyRequestRow[];
  onDownload: (row: PrivacyRequestRow) => void;
  onCancel: (row: PrivacyRequestRow) => void;
  onExport: () => void;
}

const STATUS: Record<PrivacyStatus, [Tone, IconName]> = {
  running: ['info', 'loader-circle'],
  ready: ['success', 'circle-check'],
  expired: ['neutral', 'clock'],
  failed: ['error', 'circle-alert'],
  held: ['attention', 'clock'],
  cancelled: ['neutral', 'undo-2'],
  done: ['neutral', 'trash-2'],
};

function useDetail() {
  const t = useT();
  const f = useFormat();
  return (row: PrivacyRequestRow): string | null => {
    if (!row.until) return null;
    const date = f.dateTime(row.until);
    return t(`admin.privacy.detail.${row.status}`, { date });
  };
}

function Status({ row }: { row: PrivacyRequestRow }) {
  const t = useT();
  const detail = useDetail()(row);
  const [tone, icon] = STATUS[row.status];
  return (
    <span style={{ ...stack, alignItems: 'flex-start', gap: 'var(--space-1)' }}>
      <Badge tone={tone} icon={icon}>
        {t(`admin.privacy.status.${row.status}`)}
      </Badge>
      {detail && <span style={{ ...caption, whiteSpace: 'normal' }}>{detail}</span>}
      {row.reason && (
        <span translate="no" style={{ ...caption, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
          {row.reason}
        </span>
      )}
    </span>
  );
}

function Action({
  row,
  ...on
}: { row: PrivacyRequestRow } & Omit<PrivacyRequestsProps, 'requests'>) {
  const t = useT();
  if (row.status === 'ready') {
    return (
      <Button size="sm" variant="secondary" icon="download" onClick={() => on.onDownload(row)}>
        {t('admin.privacy.download')}
      </Button>
    );
  }
  // The account's own deletion is cancelled from its banner: one Cancel for it on the page.
  if (row.status === 'held' && row.about === 'profile') {
    return (
      <Button size="sm" variant="secondary" icon="undo-2" onClick={() => on.onCancel(row)}>
        {t('admin.privacy.cancel')}
      </Button>
    );
  }
  if (row.status === 'failed') {
    return (
      <Button size="sm" variant="secondary" icon="refresh-cw" onClick={on.onExport}>
        {t('admin.privacy.tryAgain')}
      </Button>
    );
  }
  return null;
}

export function PrivacyRequests({ requests, ...on }: PrivacyRequestsProps) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={t('admin.privacy.listLabel')}
      cols={[
        { k: t('admin.privacy.cols.request'), w: 'minmax(0,1.3fr)' },
        { k: t('admin.privacy.cols.asked'), w: 'minmax(0,1.3fr)' },
        { k: t('admin.privacy.cols.status'), w: 'minmax(0,1.8fr)' },
        { k: t('admin.privacy.cols.action'), w: 'minmax(0,1fr)', end: true },
      ]}
      rows={requests.map((r) => ({
        id: r.id,
        cells: [
          {
            v: r.type,
            el: (
              <span style={stack}>
                <span>{t(`admin.privacy.type.${r.type}`)}</span>
                <span style={caption}>
                  {r.about === 'account'
                    ? t('admin.privacy.ofAccount')
                    : r.profile
                      ? t('admin.privacy.ofProfile', { name: r.profile })
                      : t('admin.privacy.ofDeletedProfile')}
                </span>
              </span>
            ),
          },
          {
            v: r.askedAt,
            el: (
              <span style={stack}>
                <span>{r.askedBy}</span>
                <span style={caption}>{f.dateTime(r.askedAt)}</span>
              </span>
            ),
          },
          { v: r.status, el: <Status row={r} /> },
          { el: <Action row={r} {...on} /> },
        ],
      }))}
      empty={t('admin.privacy.empty')}
    />
  );
}
