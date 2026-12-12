// The "/" block picker, moved from draft P1: a list under the caret's line, or a bottom sheet on a
// phone. Typing finds a block, the arrows move, Enter adds, Esc closes.
import { Icon, type IconName, TextField } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, type KeyboardEvent, type ReactNode, useState } from 'react';
import { bodyText, captionText } from '../parts.tsx';
import type { PickerItem } from './picker-items.ts';

export interface PickerProps {
  groups: readonly { group: string; label: string; items: readonly PickerItem[] }[];
  query: string;
  onQuery: (query: string) => void;
  onPick: (type: string) => void;
  onClose: () => void;
  /** A phone: a bottom sheet. */
  sheet?: boolean;
}

const ICONS: Record<string, IconName> = {
  heading: 'file-text',
  paragraph: 'file-text',
  image: 'layers',
};

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd
      style={{
        fontFamily: 'var(--font-mono)',
        padding: '0 var(--space-1)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      {children}
    </kbd>
  );
}

export function Picker({ groups, query, onQuery, onPick, onClose, sheet = false }: PickerProps) {
  const t = useT();
  const items = groups.flatMap((g) => g.items);
  const [on, setOn] = useState(0);
  const current = items[Math.min(on, items.length - 1)];
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setOn((i) => (i + step + items.length) % Math.max(items.length, 1));
    } else if (e.key === 'Enter' && current) {
      e.preventDefault();
      onPick(current.type);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };
  const list: CSSProperties = {
    width: sheet ? '100%' : 'min(100%, 24rem)',
    display: 'grid',
    gap: 'var(--space-2)',
    padding: sheet ? 'var(--space-3) var(--space-4) var(--space-5)' : 'var(--space-2)',
    background: 'var(--surface-overlay)',
    border: 'var(--border-width-hairline) solid var(--border-hairline)',
    borderRadius: sheet ? 0 : 'var(--radius-overlay)',
    borderStartStartRadius: 'var(--radius-overlay)',
    borderStartEndRadius: 'var(--radius-overlay)',
    boxShadow: 'var(--shadow-overlay)',
    ...(sheet ? { maxBlockSize: '75dvh', overflowY: 'auto', boxSizing: 'border-box' } : {}),
  };
  const body = (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys move within the listbox
    <div style={list} onKeyDown={keys}>
      <TextField
        label={t('publish.admin.picker.search')}
        type="search"
        placeholder={t('publish.admin.picker.search')}
        value={query}
        onChange={(q) => {
          setOn(0);
          onQuery(q);
        }}
        autoFocus
      />
      <div role="listbox" aria-label={t('publish.admin.picker.label')} style={{ display: 'grid' }}>
        {!items.length && <span style={captionText}>{t('publish.admin.picker.empty')}</span>}
        {groups.map(({ group, label, items: inGroup }) => (
          // biome-ignore lint/a11y/useSemanticElements: a listbox's groups are role="group"; a fieldset can't sit in a listbox
          <div key={group} role="group" aria-label={label} style={{ display: 'grid' }}>
            <span style={{ ...captionText, padding: 'var(--space-1) var(--space-2)' }}>
              {label}
            </span>
            {inGroup.map((item) => {
              const chosen = item === current;
              return (
                <div
                  key={item.type}
                  role="option"
                  aria-selected={chosen}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(item.type)}
                  onKeyDown={keys}
                  style={{
                    display: 'flex',
                    gap: 'var(--space-3)',
                    alignItems: 'center',
                    minBlockSize: 'var(--control-lg)',
                    paddingInline: 'var(--space-2)',
                    borderRadius: 'var(--radius-control)',
                    background: chosen ? 'var(--surface-selected)' : undefined,
                    cursor: 'pointer',
                  }}
                >
                  <Icon name={ICONS[item.type] ?? 'layers'} />
                  <span style={{ display: 'grid', minWidth: 0 }}>
                    <span
                      style={{
                        ...bodyText,
                        color: 'var(--text-strong)',
                        fontWeight: 'var(--weight-medium)',
                      }}
                    >
                      {item.label}
                    </span>
                    {ICONS[item.type] && (
                      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                        {t(`publish.admin.about.${item.type}`)}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!sheet && (
        <div
          style={{
            ...captionText,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            padding: 'var(--space-2)',
            borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
          }}
        >
          <span>
            <Key>↑</Key> <Key>↓</Key> {t('publish.admin.picker.keys')}
          </span>
          <span>
            <Key>Enter</Key> {t('publish.admin.picker.enter')}
          </span>
          <span>
            <Key>Esc</Key> {t('publish.admin.picker.esc')}
          </span>
        </div>
      )}
    </div>
  );
  const slash = (
    <div style={{ padding: 'var(--space-2)', fontSize: 'var(--font-size-body)' }}>
      <span translate="no">/</span>
    </div>
  );
  if (!sheet)
    return (
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {slash}
        {body}
      </div>
    );
  return (
    <>
      {slash}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the scrim closes on a tap; Esc closes it from the keyboard */}
      <div
        role="presentation"
        onClick={(e) => e.target === e.currentTarget && onClose()}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 50,
          background: 'var(--surface-scrim)',
          display: 'flex',
          alignItems: 'flex-end',
        }}
      >
        {body}
      </div>
    </>
  );
}
