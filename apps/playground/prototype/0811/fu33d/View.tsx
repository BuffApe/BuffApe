import { useT } from '@buffcore/i18n/react';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { Markdown } from './Markdown.tsx';
import type { Store } from './store.ts';

/** Props in, UI out; sample reply text is supplied by the local translated fixture. */
export function ReplyView({ store, text }: { store: Store; text: string }) {
  const t = useT();
  return (
    <main
      style={{
        ...bodyText,
        display: 'grid',
        gap: 'var(--space-5)',
        minInlineSize: 0,
        padding: 'var(--space-4)',
      }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <span style={captionText}>{t('fu33.drawn')}</span>
        <h1 style={{ margin: 0, color: 'var(--text-strong)', fontSize: 'var(--font-size-title)' }}>
          {t('fu33.title')}
        </h1>
      </header>
      <section
        aria-label={t('fu33.panel')}
        style={{
          ...panelSurface,
          minInlineSize: 0,
          maxInlineSize: 'calc(var(--space-6) * 24)',
          padding: 'var(--space-4)',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 'var(--space-4)',
        }}
      >
        <p
          style={{
            margin: 0,
            padding: 'var(--space-3)',
            background: 'var(--surface-sunken)',
            borderRadius: 'var(--radius-panel)',
          }}
        >
          {t('fu33.request')}
        </p>
        <span style={captionText}>{t('fu33.agent')}</span>
        <article
          id="sample-reply"
          aria-label={t(`fu33.state.${store.state}`)}
          style={{
            minInlineSize: 0,
            maxInlineSize: '100%',
            padding: 'var(--space-3)',
            border: 'var(--border-width-hairline) solid var(--border-hairline)',
            borderRadius: 'var(--radius-panel)',
            color: 'var(--text-strong)',
          }}
        >
          <Markdown text={text} />
        </article>
      </section>
    </main>
  );
}
