// Draft P2's docs navigation: the sidebar's groups, "On this page", and previous and next.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { type Heading, type Link, sidebar } from './content-p2-data.ts';
import {
  control,
  Data,
  hairline,
  labelText,
  mutedText,
  smallText,
  strongText,
} from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export function Sidebar({ current }: { current: string }) {
  const t = useP2T();
  return (
    <nav aria-label={t('p2.nav.docs')} style={{ display: 'grid', gap: 'var(--space-6)' }}>
      {sidebar.map((group) => (
        <div key={group.id} style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <p style={{ ...labelText, color: 'var(--text-strong)', paddingInline: 'var(--space-3)' }}>
            <Data>{group.label}</Data>
          </p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
            {group.links.map((l) => {
              const on = l.id === current;
              return (
                <li key={l.id}>
                  <a
                    href="#top"
                    aria-current={on ? 'page' : undefined}
                    style={{
                      ...smallText,
                      display: 'block',
                      paddingBlock: 'var(--space-1)',
                      paddingInline: 'var(--space-3)',
                      borderRadius: 'var(--radius-sm)',
                      textDecoration: 'none',
                      background: on ? 'var(--brand-tint)' : 'transparent',
                      color: on ? 'var(--brand-ink)' : 'var(--text-body)',
                      fontWeight: on ? 'var(--weight-semibold)' : 'var(--weight-regular)',
                    }}
                  >
                    <Data>{l.label}</Data>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** On the side at a desktop's width; at a phone's, folded at the top of the page. */
export function OnThisPage({
  headings,
  current,
  phone,
}: {
  headings: readonly Heading[];
  current?: string;
  phone?: boolean;
}) {
  const t = useP2T();
  const list = (
    <ul
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-1)',
        borderInlineStart: hairline,
      }}
    >
      {headings.map((h) => (
        <li key={h.id}>
          <a
            href={`#${h.id}`}
            style={{
              ...smallText,
              display: 'block',
              paddingBlock: 'var(--space-1)',
              paddingInlineStart: 'var(--space-3)',
              marginInlineStart: 'calc(-1 * var(--border-width-hairline))',
              borderInlineStart: `var(--border-width-selected) solid ${h.id === current ? 'var(--brand-solid)' : 'transparent'}`,
              textDecoration: 'none',
              color: h.id === current ? 'var(--text-strong)' : 'var(--text-muted)',
              fontWeight: h.id === current ? 'var(--weight-semibold)' : 'var(--weight-regular)',
            }}
          >
            <Data>{h.text}</Data>
          </a>
        </li>
      ))}
    </ul>
  );
  if (phone)
    return (
      <details style={{ borderBlock: hairline }}>
        <summary
          style={{
            ...control(true),
            justifyContent: 'space-between',
            inlineSize: '100%',
            paddingInline: 0,
            listStyle: 'none',
            boxSizing: 'border-box',
          }}
        >
          <span style={strongText}>{t('p2.toc.title')}</span>
          <Icon name="chevron-down" size="var(--icon-sm)" />
        </summary>
        <div style={{ paddingBlockEnd: 'var(--space-3)' }}>{list}</div>
      </details>
    );
  return (
    <nav aria-label={t('p2.toc.title')} style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <p style={{ ...labelText, color: 'var(--text-strong)' }}>{t('p2.toc.title')}</p>
      {list}
    </nav>
  );
}

function Turn({ link, dir, phone }: { link: Link; dir: 'prev' | 'next'; phone?: boolean }) {
  const t = useP2T();
  return (
    <a
      href="#top"
      style={{
        flex: '1 1 0',
        display: 'grid',
        gap: 'var(--space-1)',
        justifyItems: dir === 'next' && !phone ? 'end' : 'start',
        padding: 'var(--space-4)',
        border: hairline,
        borderRadius: 'var(--radius-md)',
        textDecoration: 'none',
      }}
    >
      <span
        style={{
          ...mutedText,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 'var(--space-1)',
        }}
      >
        {dir === 'prev' && <Icon name="chevron-left" size="var(--icon-sm)" />}
        {t(`p2.pager.${dir}`)}
        {dir === 'next' && <Icon name="chevron-right" size="var(--icon-sm)" />}
      </span>
      <span style={{ ...strongText, color: 'var(--text-link)' }}>
        <Data>{link.label}</Data>
      </span>
    </a>
  );
}

export function PrevNext({ prev, next, phone }: { prev?: Link; next?: Link; phone?: boolean }) {
  const t = useP2T();
  return (
    <nav
      aria-label={t('p2.pager.label')}
      style={{ display: 'flex', flexDirection: phone ? 'column' : 'row', gap: 'var(--space-3)' }}
    >
      {prev && <Turn link={prev} dir="prev" phone={phone} />}
      {next && <Turn link={next} dir="next" phone={phone} />}
    </nav>
  );
}
