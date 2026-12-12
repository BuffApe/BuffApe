// Draft P2's showcase of the frame's parts on their own: the top bar, tabs, sidebar, reading
// column, "On this page", footer and banner (CT19 builds them; every layout uses them).
import type { ReactNode } from 'react';
import { Body } from './content-p2-blocks.tsx';
import { headingsOf, installPage } from './content-p2-data.ts';
import { OnThisPage, Sidebar } from './content-p2-docs-nav.tsx';
import { Banner, Footer, Tabs, TopBar } from './content-p2-frame.tsx';
import { hairline, labelText, mutedText, titleText } from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export interface ContentP2ShowProps {
  phone?: boolean;
  language: string;
}

function Part({
  name,
  children,
  pad = true,
}: {
  name: string;
  children: ReactNode;
  pad?: boolean;
}) {
  const t = useP2T();
  return (
    <section
      style={{ display: 'grid', gap: 'var(--space-2)', alignContent: 'start', minInlineSize: 0 }}
    >
      <h2 style={labelText}>{t(`p2.show.${name}`)}</h2>
      <div
        style={{
          border: hairline,
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          background: 'var(--surface-page)',
          padding: pad ? 'var(--space-5)' : 0,
        }}
      >
        {children}
      </div>
    </section>
  );
}

export function ContentP2Show({ phone, language }: ContentP2ShowProps) {
  const t = useP2T();
  const headings = headingsOf(installPage);
  return (
    <div
      style={{
        minBlockSize: '100vh',
        display: 'grid',
        alignContent: 'start',
        gap: 'var(--space-6)',
        padding: phone ? 'var(--space-4)' : 'var(--space-10)',
        background: 'var(--surface-canvas)',
        fontFamily: 'var(--font-body)',
      }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-1)' }}>
        <h1 style={titleText}>{t('p2.show.title')}</h1>
        <p style={mutedText}>{t('p2.show.sub')}</p>
      </header>
      <Part name="banner" pad={false}>
        <Banner phone={phone} />
      </Part>
      <Part name="topBar" pad={false}>
        <TopBar phone={phone} language={language} />
      </Part>
      <Part name="tabs">
        <Tabs active="t2" phone={phone} />
      </Part>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: phone ? '1fr' : '18rem minmax(0, 1fr) 16rem',
          gap: 'var(--space-6)',
          alignItems: 'start',
        }}
      >
        <Part name="sidebar">
          <Sidebar current="d2" />
        </Part>
        <Part name="column">
          <Body blocks={installPage.body.slice(0, 5)} phone={phone} />
        </Part>
        <Part name="toc">
          <OnThisPage headings={headings} current={headings[1]?.id} />
        </Part>
      </div>
      <Part name="footer" pad={false}>
        <Footer phone={phone} />
      </Part>
    </div>
  );
}
