// Draft P2's "Copy page" button and its menu: copy as Markdown, view as Markdown, open in an AI
// chat. Without JavaScript the button is a link to the page's `.md` and the menu a details list.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';
import { control, hairline, mutedText, strongText } from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

const ITEMS: readonly [string, IconName][] = [
  ['markdown', 'copy'],
  ['view', 'file-text'],
  ['ai', 'message-square'],
];

function Menu({ phone }: { phone?: boolean }) {
  const t = useP2T();
  return (
    <div
      role="menu"
      aria-label={t('p2.copy.more')}
      style={{
        position: 'absolute',
        insetBlockStart: 'calc(100% + var(--space-1))',
        ...(phone ? { insetInlineStart: 0 } : { insetInlineEnd: 0 }),
        zIndex: 2,
        inlineSize: phone ? 'calc(100vw - 2 * var(--space-4))' : '20rem',
        padding: 'var(--space-1)',
        display: 'grid',
        background: 'var(--surface-overlay)',
        border: hairline,
        borderRadius: 'var(--radius-overlay)',
        boxShadow: 'var(--shadow-overlay)',
      }}
    >
      {ITEMS.map(([key, icon], i) => (
        <a
          key={key}
          role="menuitem"
          href="#top"
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            alignItems: 'flex-start',
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-sm)',
            textDecoration: 'none',
            background: i === 0 ? 'var(--surface-hover)' : 'transparent',
          }}
        >
          <span
            style={{
              color: 'var(--text-muted)',
              display: 'inline-flex',
              paddingBlockStart: 'var(--space-1)',
            }}
          >
            <Icon name={icon} size="var(--icon-sm)" />
          </span>
          <span style={{ display: 'grid' }}>
            <span style={{ ...strongText, fontSize: 'var(--font-size-body-sm)' }}>
              {t(`p2.copy.${key}`)}
            </span>
            <span style={mutedText}>{t(`p2.copy.${key}Sub`)}</span>
          </span>
        </a>
      ))}
    </div>
  );
}

export function CopyPage({ open, phone }: { open?: boolean; phone?: boolean }) {
  const t = useP2T();
  const edge = {
    ...control(phone),
    background: 'var(--surface-panel)',
    borderColor: 'var(--border-control)',
    color: 'var(--text-strong)',
  };
  return (
    <div style={{ position: 'relative', display: 'inline-flex', flex: 'none' }}>
      <a href="#top" style={{ ...edge, borderStartEndRadius: 0, borderEndEndRadius: 0 }}>
        <Icon name="copy" size="var(--icon-sm)" />
        {t('p2.copy.button')}
      </a>
      <a
        href="#top"
        aria-label={t('p2.copy.more')}
        aria-expanded={open}
        style={{
          ...edge,
          paddingInline: 'var(--space-2)',
          borderStartStartRadius: 0,
          borderEndStartRadius: 0,
          borderInlineStartWidth: 0,
          background: open ? 'var(--surface-selected)' : edge.background,
        }}
      >
        <Icon name="chevron-down" size="var(--icon-sm)" />
      </a>
      {open && <Menu phone={phone} />}
    </div>
  );
}
