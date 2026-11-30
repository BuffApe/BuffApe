// An item's versions, newest first: state, set, who made it and when it went live. A row opens
// the version beside the one the page shows. A view.
import type { ContentVersionRow } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import { VersionStateBadge } from './labels.tsx';
import type { SetLink } from './types.ts';

export interface VersionHistoryProps {
  versions: readonly ContentVersionRow[];
  /** The sets the versions are in, by set ID. */
  sets: Readonly<Record<string, SetLink>>;
  names: Names;
  onVersion: (versionId: string) => void;
}

export function VersionHistory({ versions, sets, names, onVersion }: VersionHistoryProps) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={t('admin.content.item.historyLabel')}
      cols={[
        { k: t('admin.content.field.version'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.content.field.state') },
        { k: t('admin.content.field.set'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.content.field.madeBy') },
        { k: t('admin.content.field.created'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.content.field.published'), w: 'minmax(0,1.4fr)' },
      ]}
      rows={versions.map((v) => {
        const set = v.setId ? sets[v.setId] : undefined;
        return {
          id: v.id,
          cells: [
            {
              v: v.versionNo,
              el: (
                <span
                  style={{
                    display: 'flex',
                    gap: 'var(--space-2)',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                  }}
                >
                  {t('admin.content.version.number', { version: v.versionNo })}
                  {v.editedByHand && (
                    <Badge icon="pencil">{t('admin.content.version.byHand')}</Badge>
                  )}
                </span>
              ),
            },
            { v: v.state, el: <VersionStateBadge state={v.state} /> },
            set ? { v: set.title } : null,
            { v: names[v.createdBy] ?? v.createdBy },
            { v: f.dateTime(v.createdAt), sort: v.createdAt },
            v.publishedAt ? { v: f.dateTime(v.publishedAt), sort: v.publishedAt } : null,
          ],
        };
      })}
      onRow={(r) => onVersion(r.id)}
    />
  );
}
