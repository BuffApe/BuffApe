// Draft P2's docs layout: the sidebar, the reading column, "On this page" on the side, previous
// and next. At a phone's width the sidebar is behind the menu button and "On this page" folds
// at the top. Search and the copy menu open over it.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { Body } from './content-p2-blocks.tsx';
import { CopyPage } from './content-p2-copy.tsx';
import { type DocPage, headingsOf, type Link } from './content-p2-data.ts';
import { OnThisPage, PrevNext, Sidebar } from './content-p2-docs-nav.tsx';
import { Frame, TopBar } from './content-p2-frame.tsx';
import { SearchDialog } from './content-p2-search.tsx';
import {
  Data,
  labelText,
  mutedText,
  readText,
  smallText,
  titleText,
  useDay,
} from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export interface ContentP2DocsProps {
  phone?: boolean;
  page: DocPage;
  /** The sidebar's link for this page. */
  current: string;
  prev?: Link;
  next?: Link;
  /** The language the reader asked for. */
  language: string;
  /** Open over the page. */
  open?: 'search' | 'copy';
  /** The page has no version in `language`, so the default language's shows, with a note. */
  fallback?: boolean;
  banner?: boolean;
}

function FallbackNote() {
  const t = useP2T();
  return (
    <p
      style={{
        ...smallText,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        justifySelf: 'start',
        paddingBlock: 'var(--space-1)',
        paddingInline: 'var(--space-3)',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--info-tint)',
        color: 'var(--info-ink)',
      }}
    >
      <Icon name="globe" size="var(--icon-sm)" />
      <span>
        <strong>{t('p2.missing.inEnglish')}</strong> {t('p2.missing.notYet')}
      </span>
    </p>
  );
}

export function DocsArticle(props: ContentP2DocsProps) {
  const t = useP2T();
  const day = useDay();
  const { phone, page, prev, next, open, fallback } = props;
  const headings = headingsOf(page);
  // At a phone's width search fills the screen, so nothing of the page shows behind it.
  if (phone && open === 'search') return <SearchDialog phone />;
  return (
    <article
      lang={fallback ? 'en' : undefined}
      style={{ display: 'grid', gap: 'var(--space-6)', minInlineSize: 0 }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-3)' }}>
        {fallback && <FallbackNote />}
        <p style={{ ...labelText, color: 'var(--brand-ink)' }}>
          <Data>{page.group}</Data>
        </p>
        <div
          style={{
            display: 'flex',
            flexDirection: phone ? 'column' : 'row',
            alignItems: phone ? 'flex-start' : 'flex-start',
            gap: 'var(--space-4)',
          }}
        >
          <h1 style={{ ...titleText, flex: 1 }}>
            <Data>{page.title}</Data>
          </h1>
          {!phone && <CopyPage open={open === 'copy'} />}
        </div>
        <p style={{ ...readText, color: 'var(--text-muted)' }}>
          <Data>{page.summary}</Data>
        </p>
        {phone && <CopyPage open={open === 'copy'} phone />}
      </header>
      {phone && <OnThisPage headings={headings} phone />}
      <Body blocks={page.body} phone={phone} />
      <p style={mutedText}>{t('p2.updated', { date: day(page.updated) })}</p>
      <PrevNext prev={prev} next={next} phone={phone} />
    </article>
  );
}

export function ContentP2Docs(props: ContentP2DocsProps) {
  const { phone, page, current, language, open, banner } = props;
  const headings = headingsOf(page);
  // At a phone's width search fills the screen, so nothing of the page shows behind it.
  if (phone && open === 'search') return <SearchDialog phone />;
  return (
    <Frame
      phone={phone}
      showBanner={banner}
      top={<TopBar phone={phone} language={language} tab="t1" />}
    >
      {phone ? (
        <div style={{ paddingBlock: 'var(--space-6)', paddingInline: 'var(--space-4)' }}>
          <DocsArticle {...props} />
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '15rem minmax(0, 46rem) 13rem',
            justifyContent: 'center',
            gap: 'var(--space-12)',
            paddingBlock: 'var(--space-10)',
            paddingInline: 'var(--space-6)',
          }}
        >
          <aside>
            <Sidebar current={current} />
          </aside>
          <DocsArticle {...props} />
          <aside>
            <OnThisPage headings={headings} current={headings[0]?.id} />
          </aside>
        </div>
      )}
      {open === 'search' && <SearchDialog phone={phone} />}
    </Frame>
  );
}
