// A list of managed profiles: used by the Profiles screen and by an account's detail.
import type { ProfileRow } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';

export interface ProfileTableProps {
  profiles: readonly ProfileRow[];
  onOpen: (profileId: string) => void;
  label: string;
  empty: ReactNode;
}

export function ProfileTable({ profiles, onOpen, label, empty }: ProfileTableProps) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={label}
      cols={[
        { k: t('admin.people.field.displayId'), w: 'minmax(0,1fr)' },
        { k: t('admin.people.field.name'), w: 'minmax(0,2fr)' },
        { k: t('admin.people.field.language'), w: 'minmax(0,1fr)' },
        { k: t('admin.people.field.created'), w: 'minmax(0,1.2fr)' },
      ]}
      rows={profiles.map((p) => ({
        id: p.id,
        cells: [
          { v: p.displayId, el: <span style={monoText}>{p.displayId}</span> },
          {
            v: p.displayName,
            el: (
              <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {p.displayName}
                </span>
                {p.isTest && <Badge tone="info">{t('admin.people.test')}</Badge>}
              </span>
            ),
          },
          { v: f.language(p.locale), sort: p.locale },
          { v: f.dateTime(p.createdAt), sort: p.createdAt },
        ],
      }))}
      onRow={(r) => onOpen(r.id)}
      empty={empty}
    />
  );
}
