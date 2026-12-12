// Draft P2's frame: the banner, the top bar (docs tabs and search, or the site's menu), the
// language switch and the footer. Every layout (docs, post, page) sits in this frame.
import type { ReactNode } from 'react';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { banner, copyright, docTabs, footerLinks, type Link, product } from './content-p2-data.ts';
import {
  control,
  Data,
  hairline,
  Kbd,
  LinkButton,
  mutedText,
  ownName,
  smallText,
} from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export function Banner({ phone }: { phone?: boolean }) {
  const t = useP2T();
  return (
    <aside
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-2)',
        paddingBlock: 'var(--space-2)',
        paddingInline: 'var(--space-4)',
        background: 'var(--brand-tint)',
        color: 'var(--brand-ink)',
        ...smallText,
      }}
    >
      <p style={{ margin: 0, color: 'var(--brand-ink)', textAlign: 'center' }}>
        <Data>{banner.text}</Data>{' '}
        <a href="#top" style={{ color: 'var(--brand-ink)', fontWeight: 'var(--weight-semibold)' }}>
          <Data>{banner.link}</Data>
        </a>
      </p>
      <a
        href="#top"
        aria-label={t('p2.banner.close')}
        style={{ ...control(phone), paddingInline: 0, color: 'var(--brand-ink)' }}
      >
        <Icon name="x" size="var(--icon-sm)" />
      </a>
    </aside>
  );
}

export function Brand() {
  return (
    <a
      href="#top"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        textDecoration: 'none',
        color: 'var(--text-strong)',
        fontFamily: 'var(--font-display)',
        fontWeight: 'var(--weight-bold)',
        fontSize: 'var(--font-size-body-lg)',
      }}
    >
      <span
        aria-hidden
        style={{
          inlineSize: 'var(--icon-lg)',
          blockSize: 'var(--icon-lg)',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--brand-solid)',
        }}
      />
      <Data>{product}</Data>
    </a>
  );
}

export function LanguageSwitch({ language, phone }: { language: string; phone?: boolean }) {
  const t = useP2T();
  return (
    <a href="#top" aria-label={t('p2.lang.label')} style={control(phone)}>
      <Icon name="globe" size="var(--icon-sm)" />
      {!phone && <span translate="no">{ownName(language)}</span>}
      {!phone && <Icon name="chevron-down" size="var(--icon-sm)" />}
    </a>
  );
}

export function SearchButton({ phone }: { phone?: boolean }) {
  const t = useP2T();
  if (phone)
    return (
      <a href="#top" aria-label={t('p2.search.label')} style={control(phone)}>
        <Icon name="search" size="var(--icon-md)" />
      </a>
    );
  return (
    <a
      href="#top"
      style={{
        ...control(),
        justifyContent: 'flex-start',
        inlineSize: '18rem',
        background: 'var(--surface-sunken)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-muted)',
      }}
    >
      <Icon name="search" size="var(--icon-sm)" />
      <span style={{ flex: 1 }}>{t('p2.search.button')}</span>
      <Kbd>{t('p2.search.key')}</Kbd>
    </a>
  );
}

/** The docs tabs; the open one is underlined. */
export function Tabs({ active, phone }: { active: string; phone?: boolean }) {
  return (
    <nav style={{ display: 'flex', gap: 'var(--space-4)', paddingInline: 'var(--space-1)' }}>
      {docTabs.map((tab) => (
        <a
          key={tab.id}
          href="#top"
          aria-current={tab.id === active ? 'page' : undefined}
          style={{
            ...control(phone),
            paddingInline: 0,
            borderRadius: 0,
            borderBlockEnd: `var(--border-width-selected) solid ${tab.id === active ? 'var(--brand-solid)' : 'transparent'}`,
            color: tab.id === active ? 'var(--text-strong)' : 'var(--text-muted)',
            fontWeight: tab.id === active ? 'var(--weight-semibold)' : 'var(--weight-medium)',
          }}
        >
          <Data>{tab.label}</Data>
        </a>
      ))}
    </nav>
  );
}

const bar = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  paddingInline: 'var(--space-6)',
  minBlockSize: 'var(--height-top-bar)',
} as const;

export function TopBar(props: {
  phone?: boolean;
  language: string;
  /** Docs: tabs and search. Site: the main menu and a call to action. */
  links?: readonly Link[];
  tab?: string;
  cta?: string;
}) {
  const t = useP2T();
  const { phone, language, links, tab, cta } = props;
  const side = phone ? { ...bar, paddingInline: 'var(--space-2)', gap: 'var(--space-1)' } : bar;
  const menu = (
    <a href="#top" aria-label={t('p2.menu.open')} style={control(true)}>
      <Icon name="menu" size="var(--icon-md)" />
    </a>
  );
  return (
    <header style={{ borderBlockEnd: hairline, background: 'var(--surface-page)' }}>
      <div style={side}>
        {phone && !links && menu}
        <Brand />
        {!phone && links && (
          <nav aria-label={t('p2.nav.main')} style={{ display: 'flex', gap: 'var(--space-1)' }}>
            {links.map((l) => (
              <a key={l.id} href="#top" style={control()}>
                <Data>{l.label}</Data>
              </a>
            ))}
          </nav>
        )}
        <span style={{ flex: 1 }} />
        {!links && <SearchButton phone={phone} />}
        <LanguageSwitch language={language} phone={phone} />
        {cta && !phone && (
          <LinkButton look="primary">
            <Data>{cta}</Data>
          </LinkButton>
        )}
        {phone && links && menu}
      </div>
      {tab && (
        <div
          style={{
            ...side,
            minBlockSize: 0,
            paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
          }}
        >
          <Tabs active={tab} phone={phone} />
        </div>
      )}
    </header>
  );
}

export function Footer({ phone }: { phone?: boolean }) {
  const t = useP2T();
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
        aria-label={t('p2.nav.footer')}
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}
      >
        {footerLinks.map((l) => (
          <a key={l.id} href="#top" style={{ ...control(phone), color: 'var(--text-muted)' }}>
            <Data>{l.label}</Data>
          </a>
        ))}
      </nav>
      <span style={{ flex: 1 }} />
      <p style={mutedText}>
        <Data>{copyright}</Data>
      </p>
    </footer>
  );
}

/** The page: banner, top bar, the layout, the footer. */
export function Frame({
  phone,
  top,
  showBanner,
  children,
}: {
  phone?: boolean;
  top: ReactNode;
  showBanner?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      id="top"
      style={{
        position: 'relative',
        minBlockSize: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--surface-page)',
        color: 'var(--text-body)',
        fontFamily: 'var(--font-body)',
      }}
    >
      {showBanner && <Banner phone={phone} />}
      {top}
      <main style={{ flex: 1 }}>{children}</main>
      <Footer phone={phone} />
    </div>
  );
}
