// Draft P4's frame: P2's top bar and the same footer, with the footer's links and an RSS link
// given by the page (the navigation's `footer` menu when built), and a campaign's bar with no
// menu. A right-to-left page sets `lang` and `dir` once, on the frame.
import type { ReactNode } from 'react';
import { copyright, footerLinks, type Link } from './content-p2-data.ts';
import { Brand, LanguageSwitch, TopBar } from './content-p2-frame.tsx';
import { control, Data, hairline, LinkButton, mutedText } from './content-p2-ui.tsx';
import { RssMark } from './content-p4-ui.tsx';
import { OwnLanguage, useP4T } from './content-p4-words.ts';

/** The feed's link in the page's head, as the blog's pages carry it (React puts it in `<head>`). */
export function FeedLink({ title }: { title: string }) {
  return <link rel="alternate" type="application/rss+xml" title={title} href="/blog/rss.xml" />;
}

export function RssLink({ phone }: { phone?: boolean }) {
  const t = useP4T();
  return (
    <a href="/blog/rss.xml" style={{ ...control(phone), color: 'var(--text-muted)' }}>
      <RssMark />
      {t('p4.blog.rss')}
    </a>
  );
}

function Footer({ phone, links, rss }: { phone?: boolean; links: readonly Link[]; rss?: boolean }) {
  const t = useP4T();
  return (
    <footer
      style={{
        display: 'flex',
        flexDirection: phone ? 'column' : 'row',
        alignItems: phone ? 'flex-start' : 'center',
        gap: 'var(--space-4)',
        paddingBlock: 'var(--space-8)',
        paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
        borderBlockStart: hairline,
        background: 'var(--surface-page)',
      }}
    >
      <Brand />
      <nav
        aria-label={t('p4.nav.footer')}
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}
      >
        {links.map((l) => (
          <a key={l.id} href="#top" style={{ ...control(phone), color: 'var(--text-muted)' }}>
            <Data>{l.label}</Data>
          </a>
        ))}
        {rss && <RssLink phone={phone} />}
      </nav>
      <span style={{ flex: 1 }} />
      <p style={mutedText}>
        <Data>{copyright}</Data>
      </p>
    </footer>
  );
}

/** A campaign's bar: the brand, the language and its one call to action, no menu. */
function CampaignBar({ phone, language, cta }: { phone?: boolean; language: string; cta: string }) {
  return (
    <header style={{ borderBlockEnd: hairline, background: 'var(--surface-page)' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: phone ? 'var(--space-1)' : 'var(--space-3)',
          paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
          minBlockSize: 'var(--height-top-bar)',
        }}
      >
        <Brand />
        <span style={{ flex: 1 }} />
        <LanguageSwitch language={language} phone={phone} />
        {!phone && (
          <LinkButton look="primary">
            <Data>{cta}</Data>
          </LinkButton>
        )}
      </div>
    </header>
  );
}

export interface SiteFrameProps {
  phone?: boolean;
  /** The language the reader asked for. */
  language: string;
  /** A right-to-left scene's own language (`ar`): the frame's words and direction follow it. */
  own?: string;
  links?: readonly Link[];
  footer?: readonly Link[];
  cta?: string;
  /** A campaign page: no menu, the one call to action in the bar. */
  campaign?: boolean;
  /** Blog pages: the feed's link in the head and in the footer. */
  rss?: string;
  children: ReactNode;
}

export function SiteFrame(props: SiteFrameProps) {
  const { phone, language, own, links, footer = footerLinks, cta, campaign, rss } = props;
  return (
    <OwnLanguage.Provider value={own}>
      <div
        id="top"
        lang={own}
        dir={own ? 'rtl' : undefined}
        style={{
          minBlockSize: '100vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--surface-page)',
          color: 'var(--text-body)',
          fontFamily: 'var(--font-body)',
        }}
      >
        {rss && <FeedLink title={rss} />}
        {campaign && cta ? (
          <CampaignBar phone={phone} language={language} cta={cta} />
        ) : (
          <TopBar phone={phone} language={language} links={links} cta={cta} />
        )}
        <main style={{ flex: 1 }}>{props.children}</main>
        <Footer phone={phone} links={footer} rss={Boolean(rss)} />
      </div>
    </OwnLanguage.Provider>
  );
}
