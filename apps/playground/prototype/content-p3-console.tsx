// Draft P3: the console after the first run with Blog added. A one-time notice says the starter
// drafts were made, with a link to them; closing it never shows it again. Nothing was published.
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { captionText, monoText } from '../../../packages/admin-shell/src/components/styles.ts';
import { starters } from './content-p3-data.ts';
import { useP3T, useP3Tx } from './content-p3-words.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

export function StarterNotice() {
  const t = useP3T();
  const tx = useP3Tx();
  return (
    <Page
      audit={false}
      title={t('p3.console.posts')}
      sub={t('p3.console.sub')}
      actions={<Button icon="plus">{t('p3.console.new')}</Button>}
    >
      <Banner
        tone="success"
        icon="sparkles"
        title={t('p3.console.starters', { count: starters.length })}
        onDismiss={() => {}}
        dismissLabel={t('p3.console.dismiss')}
        action={
          <Button variant="secondary" size="sm">
            {t('p3.console.open')}
          </Button>
        }
      >
        {t('p3.console.startersLine')}
      </Banner>
      <Panel title={t('p3.console.list', { count: starters.length })} flush>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {starters.map((s) => (
            <li
              key={s.id}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 'var(--space-2) var(--space-4)',
                padding: 'var(--space-3) var(--space-4)',
                borderBlockStart: hairline,
              }}
            >
              <span style={{ flex: '2 1 14rem', minWidth: 0, display: 'grid' }}>
                <span
                  translate="no"
                  style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--text-strong)' }}
                >
                  {s.title}
                </span>
                <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
                  {s.path}
                </span>
              </span>
              <Badge>{t('p3.status.draft')}</Badge>
              <span style={{ ...captionText, flex: '1 1 10rem' }}>
                {tx('p3.console.from', { template: s.template })}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </Page>
  );
}
