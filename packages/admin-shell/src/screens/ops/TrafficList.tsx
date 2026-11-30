// Status's outside services: each AI provider and each channel (email, push) named by its
// services, judged by the last 15 minutes. Nothing sent is Unknown, never green; a channel with no
// service on is Off; with nothing sent, a channel's failed test is said.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { TrafficCheck } from './status-types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;

export const NAME = 'minmax(0,1.6fr)';
export const STATE = 'minmax(0,1fr)';
export const DETAIL = 'minmax(0,2.2fr)';

function useDetail(checkedAt: string) {
  const t = useT();
  const f = useFormat();
  return (s: TrafficCheck) => {
    if (s.status === 'off') return t('admin.ops.status.noService');
    if (s.total > 0) {
      return t(`admin.ops.status.failed.${s.kind}`, {
        failed: f.number(s.failed),
        total: f.number(s.total),
        count: s.total,
      });
    }
    if (s.lastTest && !s.lastTest.ok) {
      return t('admin.ops.status.testFailed', { date: f.ago(s.lastTest.at, checkedAt) });
    }
    return t(`admin.ops.status.none.${s.kind}`);
  };
}

export function TrafficList({
  rows,
  checkedAt,
}: {
  rows: readonly TrafficCheck[];
  checkedAt: string;
}) {
  const t = useT();
  const detail = useDetail(checkedAt);
  return (
    <DataList
      label={t('admin.ops.status.traffic')}
      cols={[
        { k: t('admin.ops.status.traffic'), w: NAME },
        { k: t('admin.ops.status.cols.state'), w: STATE },
        { k: t('admin.ops.status.cols.last15'), w: DETAIL },
      ]}
      rows={rows.map((s) => {
        const kind = t(`admin.ops.status.kind.${s.kind}`);
        return {
          id: s.key,
          cells: [
            {
              v: s.name,
              el: (
                <span style={stack}>
                  <span>{s.name}</span>
                  {/* A channel with no service on is already named by its kind. */}
                  {s.name !== kind && <span style={caption}>{kind}</span>}
                </span>
              ),
            },
            {
              el:
                s.status === 'off' ? (
                  <Badge icon="power">{t('admin.ops.status.off')}</Badge>
                ) : (
                  <Badge status={s.status} />
                ),
            },
            { el: <span style={caption}>{detail(s)}</span> },
          ],
        };
      })}
      empty={t('admin.ops.status.noTraffic')}
    />
  );
}
