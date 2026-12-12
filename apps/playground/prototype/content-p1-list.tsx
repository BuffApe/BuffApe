// Draft P1: one kind's records (Docs): title, path, status and who changed each last.
import { useLocale } from '@buffcore/i18n/react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { DataList } from '../../../packages/admin-shell/src/components/DataList.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Select } from '../../../packages/admin-shell/src/components/Select.tsx';
import { captionText, monoText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { Data, StatusBadge } from './content-p1-blocks.tsx';
import type { DocRow } from './content-p1-data.ts';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

export interface ContentP1ListProps {
  docs: readonly DocRow[];
}

export function ContentP1List({ docs }: ContentP1ListProps) {
  const t = useP1T();
  const { locale } = useLocale();
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const moment = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  return (
    <Page
      audit={false}
      title={t('p1.docs.title')}
      sub={t('p1.docs.sub')}
      actions={
        <Button icon="plus" onClick={tap}>
          {t('p1.docs.new')}
        </Button>
      }
    >
      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}
      >
        <div style={{ flex: '1 1 16rem', maxWidth: '28rem' }}>
          <TextField
            label={t('p1.docs.search')}
            placeholder={t('p1.docs.searchHint')}
            type="search"
          />
        </div>
        <Select
          label={t('p1.status.label')}
          value=""
          onChange={tap}
          options={[
            { value: '', label: t('p1.status.all') },
            { value: 'draft', label: t('p1.status.draft') },
            { value: 'scheduled', label: t('p1.status.scheduled') },
            { value: 'published', label: t('p1.status.published') },
          ]}
        />
      </div>
      <DataList
        label={t('p1.docs.list')}
        cols={[
          { k: t('p1.col.title'), w: 'minmax(0,2fr)' },
          { k: t('p1.col.path'), w: 'minmax(0,2fr)' },
          { k: t('p1.col.status'), w: 'minmax(0,1.4fr)' },
          { k: t('p1.col.updated'), w: 'minmax(0,1.4fr)' },
        ]}
        rows={docs.map((d) => ({
          id: d.id,
          cells: [
            { v: d.title, el: <Data>{d.title}</Data> },
            {
              v: d.path,
              el: <Data style={{ ...monoText, overflowWrap: 'anywhere' }}>{d.path}</Data>,
            },
            {
              v: d.status,
              el: (
                <span style={{ display: 'grid', gap: 'var(--space-1)', justifyItems: 'start' }}>
                  <StatusBadge status={d.status} />
                  {d.changed && <span style={captionText}>{t('p1.status.changed')}</span>}
                  {d.at && (
                    <span style={captionText}>
                      {t('p1.status.at', { at: moment.format(new Date(d.at)) })}
                    </span>
                  )}
                </span>
              ),
            },
            {
              v: d.updated,
              el: (
                <span style={{ display: 'grid' }}>
                  <span>{day.format(new Date(d.updated))}</span>
                  <Data style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                    {d.by}
                  </Data>
                </span>
              ),
            },
          ],
        }))}
        onRow={tap}
      />
    </Page>
  );
}
