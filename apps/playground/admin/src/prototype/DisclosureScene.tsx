import { Disclosure, Page } from '@buffcore/admin-shell';
import { useLocale, useT } from '@buffcore/i18n/react';
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';

export interface DisclosureItem {
  id: string;
  number: number;
}
export interface DisclosureSceneProps {
  summaryKey: string;
  count?: number;
  items: DisclosureItem[];
  previewItems?: DisclosureItem[];
  defaultOpen?: boolean;
  dir?: 'rtl';
  focus?: boolean;
}

const listStyle: CSSProperties = {
  margin: 0,
  paddingInlineStart: 'var(--space-5)',
  display: 'grid',
  gap: 'var(--space-3)',
};

function DependencyList({ items, children }: { items: DisclosureItem[]; children?: ReactNode }) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  return (
    <ul style={listStyle}>
      {items.map((item) => (
        <li key={item.id}>
          {t('playground.disclosure.dependency', { number: number.format(item.number) })}
        </li>
      ))}
      {children && (
        <li style={{ listStyleType: 'none', marginInlineStart: 'calc(-1 * var(--space-5))' }}>
          {children}
        </li>
      )}
    </ul>
  );
}

/** Sample content comes entirely from the scene's props; the control manages only its UI state. */
export function DisclosureScene(props: DisclosureSceneProps) {
  const { summaryKey, count, items, previewItems, defaultOpen, dir, focus } = props;
  const t = useT();
  const { locale } = useLocale();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) root.current?.querySelector('button')?.focus();
  }, [focus]);
  const disclosure = (
    <Disclosure
      summary={t(summaryKey, {
        count: new Intl.NumberFormat(locale).format(count ?? items.length),
      })}
      defaultOpen={defaultOpen}
    >
      <DependencyList items={items} />
    </Disclosure>
  );
  return (
    <div ref={root} dir={dir} data-disclosure-focus={focus || undefined} style={{ height: '100%' }}>
      {focus && (
        // The snapshot clears native focus before capture; keep this scene's focus example visible.
        <style>{`[data-disclosure-focus] button{outline:var(--focus-ring-width) solid var(--focus-ring)!important;outline-offset:var(--focus-ring-gap)}`}</style>
      )}
      <Page title={t('playground.disclosure.title')} sub={t('playground.disclosure.intro')}>
        {previewItems ? (
          <DependencyList items={previewItems}>{disclosure}</DependencyList>
        ) : (
          disclosure
        )}
      </Page>
    </div>
  );
}
