import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextArea } from '../../../packages/admin-shell/src/components/TextArea.tsx';
import type { SimpleData } from './studio-simple-data.ts';

/** The panel's header, its conversation and the composer, for any page. */
export function PanelFrame({
  data,
  page,
  draft,
  children,
}: {
  data: Pick<SimpleData, 'agent' | 'product'>;
  page: string;
  /** What the composer already says: a step the person opened, ready for a line more. */
  draft?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <aside
      aria-label={t('studio.frame.panel.title')}
      style={{
        height: '100%',
        minHeight: 0,
        boxSizing: 'border-box',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        background: 'var(--surface-sunken)',
        borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-3) var(--space-4)',
          borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 'var(--control-sm)',
            height: 'var(--control-sm)',
            borderRadius: 'var(--radius-pill)',
            background: 'var(--brand-tint)',
            color: 'var(--brand-ink)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="sparkles" size="var(--icon-sm)" />
        </span>
        <span style={{ display: 'grid', minWidth: 0 }}>
          <strong translate="no" style={{ color: 'var(--text-strong)' }}>
            {data.agent}
          </strong>
          <span style={captionText}>
            {t('studio.frame.panel.where', { where: data.product.machine })}
          </span>
        </span>
      </header>
      <ol
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 'var(--space-4)',
          display: 'grid',
          gap: 'var(--space-3)',
          alignContent: 'start',
          overflow: 'auto',
          minHeight: 0,
        }}
      >
        {children}
      </ol>
      <Composer page={page} draft={draft} />
    </aside>
  );
}

/** Say something to the agent. Send is the quieter button: Approve stays the page's one primary. */
function Composer({ page, draft = '' }: { page: string; draft?: string }) {
  const t = useT();
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-3) var(--space-4)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        background: 'var(--surface-page)',
      }}
    >
      <TextArea
        label={t('studio.frame.panel.about', { page: t(`studio.frame.page.${page}`) })}
        value={draft}
        onChange={() => {}}
        placeholder={t('studio.frame.panel.placeholder')}
        rows={2}
        autoGrow
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button variant="secondary" icon="send">
          {t('studio.frame.panel.send')}
        </Button>
      </div>
    </div>
  );
}
