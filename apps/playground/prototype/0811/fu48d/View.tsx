import { useLocale, useT } from '@buffcore/i18n/react';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, groups, type Store, sortedRows, tabs } from './store.ts';
import { DrawnTabs, target } from './Tabs.tsx';
export const stack = { display: 'grid', minInlineSize: 0, gap: 'var(--space-3)' } as const;
export function TargetsView({
  store,
  dispatch,
}: {
  store: Store;
  dispatch: (action: Action) => void;
}) {
  const t = useT();
  const { locale, dir } = useLocale();
  const label = (key: string) => t(`fu48.${store.state === 'long' ? 'long.' : ''}${key}`);
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu48.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu48.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu48.intro')}</p>
      </header>
      {groups.map((group) => (
        <section
          key={group}
          data-group={group}
          style={{ ...panelSurface, ...stack, padding: 'var(--space-4)' }}
        >
          <h2 style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>{t(`fu48.${group}`)}</h2>
          <DrawnTabs
            label={t(`fu48.${group}`)}
            value={store.selected[group]}
            rtl={dir === 'rtl'}
            tabs={tabs[group].map((id) => ({
              id,
              label: label(id),
              disabled: store.state === 'disabled' || id === 'history',
            }))}
            reason={t(
              store.state === 'disabled'
                ? 'fu48.disabledReason'
                : group === 'agents'
                  ? 'fu48.reason'
                  : 'fu48.hint',
            )}
            content={t('fu48.panel', { tab: label(store.selected[group]) })}
            onChange={(tab) => dispatch({ type: 'select', group, tab })}
          />
        </section>
      ))}
      <section style={{ ...panelSurface, ...stack, padding: 'var(--space-4)' }}>
        <h2 style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>{t('fu48.work')}</h2>
        <table style={{ tableLayout: 'fixed', inlineSize: '100%', borderCollapse: 'collapse' }}>
          <caption style={{ ...captionText, textAlign: 'start' }}>{t('fu48.work')}</caption>
          <thead>
            <tr>
              {(['name', 'status'] as const).map((column) => (
                <th
                  key={column}
                  scope="col"
                  aria-sort={
                    store.sort === column ? (store.ascending ? 'ascending' : 'descending') : 'none'
                  }
                  style={{
                    textAlign: 'start',
                    verticalAlign: 'top',
                    borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
                  }}
                >
                  <button
                    type="button"
                    data-sort={column}
                    aria-label={t('fu48.sort', { column: label(column) })}
                    onClick={() => dispatch({ type: 'sort', column })}
                    style={{
                      ...target,
                      inlineSize: '100%',
                      textAlign: 'start',
                      color: 'var(--text-muted)',
                      border: 0,
                      background: 'var(--surface-sunken)',
                    }}
                  >
                    {label(column)}
                    {store.sort === column && (
                      <span aria-hidden="true">{store.ascending ? ' ↑' : ' ↓'}</span>
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows(store, locale, (key) => t(`fu48.row.${key}`)).map((row) => (
              <tr key={row.id} data-row={row.id}>
                <td style={{ padding: 'var(--space-3)' }}>{t(`fu48.row.${row.name}`)}</td>
                <td style={{ padding: 'var(--space-3)' }}>{t(`fu48.row.${row.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
