// The navigation editor, moved from draft P1: the top bar's and the footer's links in one language,
// changed here and made live together with "Publish menus". A language with no menu of its own
// shows the default language's, read only, until someone makes one. A view: props in, UI out
// (`NavScreen` wires it).
import { Badge, Banner, Button, Page, Select } from '@buffcore/admin-shell';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { MARK, WithData } from '../parts.tsx';
import type { EditLink } from './links.ts';
import { MenuPanel } from './MenuPanel.tsx';

export type { MenuKey } from '@buffcore/contracts/content';

import type { MenuKey } from '@buffcore/contracts/content';

export interface NavViewProps {
  languages: readonly string[];
  language: string;
  onLanguage?: (language: string) => void;
  top: EditLink[];
  footer: EditLink[];
  /** Where a link leads, as the editor shows it. */
  target: (link: EditLink) => string;
  /** This language has no menu of its own: the default language's links show, read only. */
  fallback?: string;
  onMake?: () => void;
  /** Changes waiting to go live. */
  dirty?: boolean;
  publishing?: boolean;
  onPublish?: () => void;
  onChange?: (key: MenuKey, links: EditLink[]) => void;
  onAdd?: (key: MenuKey) => void;
  /** The link being renamed, when a scene opens with one. */
  renaming?: string;
  /** Loading, an error, or what the last publish said, over the menus. */
  state?: ReactNode;
  sheet?: ReactNode;
}

export function NavView(props: NavViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const names = new Intl.DisplayNames([locale], { type: 'language' });
  const name = (l: string) => names.of(l) ?? l;
  /** A language by its own name ("Español"), as its speakers look for it. */
  const own = (l: string) => {
    const n = new Intl.DisplayNames([l], { type: 'language' }).of(l) ?? l;
    return n.charAt(0).toLocaleUpperCase(l) + n.slice(1);
  };
  const { fallback, language, onChange, onAdd } = props;
  const editable = !fallback;
  const panel = (key: MenuKey, title: string) => (
    <MenuPanel
      title={title}
      links={props[key]}
      target={props.target}
      {...(editable && onChange ? { onChange: (links: EditLink[]) => onChange(key, links) } : {})}
      {...(editable && onAdd ? { onAdd: () => onAdd(key) } : {})}
      {...(key === 'top' && props.renaming ? { renaming: props.renaming } : {})}
    />
  );
  return (
    <Page
      audit={false}
      title={t('publish.admin.nav.title')}
      sub={t('publish.admin.nav.sub')}
      actions={
        editable && (
          <span
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 'var(--space-2)',
              alignItems: 'center',
            }}
          >
            {props.dirty && (
              <Badge tone="neutral" icon="pencil">
                {t('publish.admin.nav.draft')}
              </Badge>
            )}
            <Button disabled={!props.dirty} loading={props.publishing} onClick={props.onPublish}>
              {t('publish.admin.nav.publish')}
            </Button>
          </span>
        )
      }
    >
      <div style={{ maxWidth: '16rem' }}>
        <Select
          label={t('publish.admin.nav.language')}
          value={language}
          onChange={(l) => props.onLanguage?.(l)}
          options={props.languages.map((l) => ({ value: l, label: name(l) }))}
        />
      </div>
      {props.state}
      {fallback && (
        <Banner
          tone="info"
          action={
            props.onMake && (
              <Button variant="secondary" size="sm" icon="plus" onClick={props.onMake}>
                <span>
                  <WithData
                    text={t('publish.admin.nav.make', { language: MARK })}
                    values={[own(language)]}
                  />
                </span>
              </Button>
            )
          }
        >
          <WithData
            text={t('publish.admin.nav.uses', { language: MARK, fallback: MARK })}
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
        {panel('top', t('publish.admin.nav.top'))}
        {panel('footer', t('publish.admin.nav.footer'))}
      </div>
      {props.sheet}
    </Page>
  );
}
