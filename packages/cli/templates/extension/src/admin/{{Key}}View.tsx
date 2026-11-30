import { DataList, Page } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';

export interface {{Key}}ViewProps {
  items: readonly { id: string; title: string }[];
}

/** Props in, UI out. Wire the screen after its prototype is approved. */
export function {{Key}}View({ items }: {{Key}}ViewProps) {
  const t = useT();
  return (
    <Page title={t('{{key}}.admin.title')} audit>
      <DataList
        label={t('{{key}}.admin.title')}
        cols={[{ k: t('{{key}}.admin.column'), w: 'minmax(0,1fr)' }]}
        rows={items.map(({ id, title }) => ({ id, cells: [{ v: title }] }))}
        empty={t('{{key}}.admin.empty')}
      />
    </Page>
  );
}
