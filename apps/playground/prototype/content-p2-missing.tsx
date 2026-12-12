// Draft P2's "not found" page, in the docs frame, with search and a way home. (A page missing in
// the reader's language shows the default language's with a note: the docs layout's `fallback`.)
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { Frame, TopBar } from './content-p2-frame.tsx';
import { control, hairline, LinkButton, labelText, readText, titleText } from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export interface ContentP2MissingProps {
  phone?: boolean;
  language: string;
}

export function ContentP2Missing({ phone, language }: ContentP2MissingProps) {
  const t = useP2T();
  return (
    <Frame phone={phone} top={<TopBar phone={phone} language={language} tab="t1" />}>
      <section
        style={{
          display: 'grid',
          justifyItems: 'center',
          textAlign: 'center',
          gap: 'var(--space-4)',
          maxInlineSize: '36rem',
          marginInline: 'auto',
          paddingBlock: phone ? 'var(--space-12)' : 'var(--space-20)',
          paddingInline: 'var(--space-4)',
        }}
      >
        <p style={{ ...labelText, color: 'var(--brand-ink)' }}>{t('p2.missing.code')}</p>
        <h1 style={titleText}>{t('p2.missing.title')}</h1>
        <p style={{ ...readText, color: 'var(--text-muted)' }}>{t('p2.missing.text')}</p>
        <form
          action="#top"
          style={{
            ...control(phone),
            justifyContent: 'flex-start',
            inlineSize: '100%',
            boxSizing: 'border-box',
            minBlockSize: 'var(--control-xl)',
            marginBlockStart: 'var(--space-2)',
            background: 'var(--surface-panel)',
            border: `var(--border-width-control) solid var(--border-control)`,
            color: 'var(--text-muted)',
          }}
        >
          <Icon name="search" size="var(--icon-md)" />
          <input
            aria-label={t('p2.search.label')}
            placeholder={t('p2.search.label')}
            style={{
              flex: 1,
              minInlineSize: 0,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              font: 'inherit',
              color: 'var(--text-strong)',
            }}
          />
        </form>
        <LinkButton
          look="quiet"
          phone={phone}
          style={{ color: 'var(--text-link)', border: hairline }}
        >
          <Icon name="arrow-left" size="var(--icon-sm)" />
          {t('p2.missing.home')}
        </LinkButton>
      </section>
    </Frame>
  );
}
