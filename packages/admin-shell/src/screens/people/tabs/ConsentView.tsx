// An account's Consent tab: every consent record (what was agreed and about whom, how it was
// verified, which legal text in which language, who gave it and when, withdrawn or not). Read
// only: consent is given and withdrawn by members in the app. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { useFormat } from '../../../hooks.ts';
import { caption, stack, TabBody } from './parts.tsx';
import type { ConsentRow } from './types.ts';

export interface ConsentViewProps {
  consents: readonly ConsentRow[];
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

function Standing({ row }: { row: ConsentRow }) {
  const t = useT();
  const f = useFormat();
  if (!row.withdrawnAt) {
    return (
      <Badge tone="success" icon="circle-check">
        {t('admin.consent.given')}
      </Badge>
    );
  }
  return (
    <span style={{ ...stack, alignItems: 'flex-start', gap: 'var(--space-1)' }}>
      <Badge tone="neutral" icon="undo-2">
        {t('admin.consent.withdrawn')}
      </Badge>
      <span style={caption}>
        {row.withdrawnBy
          ? t('admin.consent.withdrawnBy', {
              name: row.withdrawnBy,
              date: f.dateTime(row.withdrawnAt),
            })
          : f.dateTime(row.withdrawnAt)}
      </span>
    </span>
  );
}

export function ConsentView({ consents, state }: ConsentViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <TabBody sub={t('admin.consent.sub')}>
      {state ?? (
        <DataList
          label={t('admin.consent.listLabel')}
          cols={[
            { k: t('admin.consent.cols.kind'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.consent.cols.method'), w: 'minmax(0,1.1fr)' },
            { k: t('admin.consent.cols.text'), w: 'minmax(0,1fr)' },
            { k: t('admin.consent.cols.given'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.consent.cols.state'), w: 'minmax(0,1.3fr)' },
          ]}
          rows={consents.map((c) => ({
            id: c.id,
            cells: [
              {
                v: c.kind,
                el: (
                  <span style={stack}>
                    <span>{c.kind}</span>
                    <span style={caption}>
                      {c.profile
                        ? t('admin.consent.about', { name: c.profile })
                        : t('admin.consent.aboutAccount')}
                    </span>
                  </span>
                ),
              },
              { v: c.method },
              {
                v: c.textVersion,
                el: (
                  <span style={stack}>
                    <span>{t('admin.consent.version', { version: c.textVersion })}</span>
                    <span style={caption}>{f.language(c.textLocale)}</span>
                  </span>
                ),
              },
              {
                v: c.givenAt,
                el: (
                  <span style={stack}>
                    <span>{c.givenBy}</span>
                    <span style={caption}>{f.dateTime(c.givenAt)}</span>
                  </span>
                ),
              },
              { v: c.withdrawnAt ? 1 : 0, el: <Standing row={c} /> },
            ],
          }))}
          empty={t('admin.consent.empty')}
        />
      )}
    </TabBody>
  );
}
