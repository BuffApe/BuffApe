// Draft P1: navigation: the top bar's and the footer's links, per language: reorder, add, rename,
// remove; a menu with no links yet; the sheet that adds one.
import { useLocale } from '@buffcore/i18n/react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { IconButton } from '../../../packages/admin-shell/src/components/IconButton.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { Select } from '../../../packages/admin-shell/src/components/Select.tsx';
import { bodyText, monoText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { Data, MARK, WithData } from './content-p1-blocks.tsx';
import type { NavLink } from './content-p1-data.ts';
import { NavAddSheet } from './content-p1-nav-sheet.tsx';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

export interface ContentP1NavProps {
  languages: readonly string[];
  language: string;
  top: readonly NavLink[];
  footer: readonly NavLink[];
  /** The link being renamed. */
  renaming?: string;
  /** Nothing changed yet: no badge, and Publish menus can't be pressed. */
  unchanged?: boolean;
  /** This language has no menu of its own: the default language's links show, read only. */
  fallback?: string;
  /** The add-a-link sheet is open, leading to a page or to an address. */
  adding?: 'page' | 'address';
  /** The pages the sheet offers. */
  pages?: readonly { id: string; title: string; path: string }[];
}

export function ContentP1Nav({
  languages,
  language,
  top,
  footer,
  renaming,
  unchanged,
  fallback,
  adding,
  pages = [],
}: ContentP1NavProps) {
  const t = useP1T();
  const { locale } = useLocale();
  const names = new Intl.DisplayNames([locale], { type: 'language' });
  const name = (l: string) => names.of(l) ?? l;
  /** A language by its own name ("Español"), as its speakers look for it. */
  const own = (l: string) => {
    const n = new Intl.DisplayNames([l], { type: 'language' }).of(l) ?? l;
    return n.charAt(0).toLocaleUpperCase(l) + n.slice(1);
  };
  return (
    <Page
      audit={false}
      title={t('p1.nav.title')}
      sub={t('p1.nav.sub')}
      actions={
        <span
          style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}
        >
          {!fallback && (
            <>
              {!unchanged && (
                <Badge tone="neutral" icon="pencil">
                  {t('p1.nav.draft')}
                </Badge>
              )}
              <Button disabled={unchanged} onClick={tap}>
                {t('p1.nav.publish')}
              </Button>
            </>
          )}
        </span>
      }
    >
      <div style={{ maxWidth: '16rem' }}>
        <Select
          label={t('p1.nav.language')}
          value={language}
          onChange={tap}
          options={languages.map((l) => ({ value: l, label: name(l) }))}
        />
      </div>
      {fallback && (
        <Banner
          tone="info"
          action={
            <Button variant="secondary" size="sm" icon="plus" onClick={tap}>
              <span>
                <WithData text={t('p1.nav.make', { language: MARK })} values={[own(language)]} />
              </span>
            </Button>
          }
        >
          <WithData
            text={t('p1.nav.uses', { language: MARK, fallback: MARK })}
            values={[own(language), name(fallback)]}
          />
        </Banner>
      )}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-5)',
          alignItems: 'flex-start',
        }}
      >
        <Menu
          title={t('p1.nav.top')}
          links={top}
          renaming={renaming}
          readOnly={Boolean(fallback)}
        />
        <Menu title={t('p1.nav.footer')} links={footer} readOnly={Boolean(fallback)} />
      </div>
      {adding && <NavAddSheet to={adding} pages={pages} />}
    </Page>
  );
}

function Menu({
  title,
  links,
  renaming,
  readOnly = false,
}: {
  title: string;
  links: readonly NavLink[];
  renaming?: string;
  /** Another language's links, shown until this language has its own menu. */
  readOnly?: boolean;
}) {
  const t = useP1T();
  return (
    <div style={{ flex: '1 1 22rem', minWidth: 0 }}>
      <Panel
        title={title}
        action={
          readOnly ? undefined : (
            <Button variant="secondary" size="sm" icon="plus" onClick={tap}>
              {t('p1.nav.add')}
            </Button>
          )
        }
        flush
      >
        {links.length === 0 && (
          <p
            style={{
              ...bodyText,
              color: 'var(--text-muted)',
              margin: 0,
              padding: 'var(--space-4)',
            }}
          >
            {t('p1.nav.empty')}
          </p>
        )}
        <ol aria-label={title} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {links.map((l, i) => (
            <li
              key={l.id}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                alignItems: 'center',
                padding: 'var(--space-2) var(--space-4)',
                borderBlockStart: i
                  ? 'var(--border-width-hairline) solid var(--border-hairline)'
                  : 0,
              }}
            >
              {l.id === renaming ? (
                <Rename link={l} />
              ) : (
                <>
                  <span style={{ display: 'grid', flex: '1 1 10rem', minWidth: 0 }}>
                    <Data
                      style={{
                        ...bodyText,
                        color: 'var(--text-strong)',
                        fontWeight: 'var(--weight-medium)',
                      }}
                    >
                      {l.name}
                    </Data>
                    <span
                      translate="no"
                      title={l.to}
                      style={{
                        ...monoText,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {l.to}
                    </span>
                  </span>
                  {!readOnly && (
                    <span style={{ display: 'flex', gap: 'var(--space-1)' }}>
                      <IconButton
                        icon="chevron-up"
                        label={t('p1.nav.up', { name: l.name })}
                        disabled={i === 0}
                        onClick={tap}
                      />
                      <IconButton
                        icon="chevron-down"
                        label={t('p1.nav.down', { name: l.name })}
                        disabled={i === links.length - 1}
                        onClick={tap}
                      />
                      <IconButton
                        icon="pencil"
                        label={t('p1.nav.rename', { name: l.name })}
                        onClick={tap}
                      />
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

function Rename({ link }: { link: NavLink }) {
  const t = useP1T();
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-2)',
        alignItems: 'flex-end',
        flex: 1,
      }}
    >
      <div style={{ flex: '1 1 10rem', minWidth: 0 }}>
        <TextField label={t('p1.nav.name')} value={link.name} maxLength={80} />
      </div>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button variant="ghost" size="sm" icon="trash-2" onClick={tap}>
          {t('p1.nav.remove')}
        </Button>
        <Button variant="secondary" size="sm" onClick={tap}>
          {t('p1.nav.cancel')}
        </Button>
        <Button size="sm" onClick={tap}>
          {t('p1.nav.save')}
        </Button>
      </span>
    </div>
  );
}
