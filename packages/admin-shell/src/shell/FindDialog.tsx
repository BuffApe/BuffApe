// The shell's local page picker. Shared with the rail's prototype scenes.
import { useLocale, useT } from '@buffcore/i18n/react';
import { type KeyboardEvent, useEffect, useId, useState } from 'react';
import { Button } from '../components/Button.tsx';
import { dialogTitle, overlayCard, scrim, useDialog } from '../components/dialog.ts';
import { controlStyle, fieldLabel } from '../components/field.tsx';
import { IconButton } from '../components/IconButton.tsx';
import type { RailSection } from '../components/Rail.tsx';
import { captionText } from '../components/styles.ts';
import { PHONE_BELOW, useNarrow } from '../use-narrow.ts';
import { type FindPage, findPages } from './find-pages.ts';

interface Props {
  sections: readonly RailSection[];
  onGo: (id: string) => void;
  onClose: () => void;
}

export function FindDialog({ sections, onGo, onClose }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const narrow = useNarrow(PHONE_BELOW);
  const { ref, onKeyDown } = useDialog(onClose);
  const id = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [focus, setFocus] = useState(false);
  const pages = findPages(sections, query, locale);
  const selected = Math.min(index, Math.max(0, pages.length - 1));
  const activeId = pages[selected] ? `${id}-${pages[selected].id}` : undefined;
  useEffect(() => ref.current?.querySelector('input')?.focus(), [ref]);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  const choose = (page: FindPage) => {
    onGo(page.id);
    onClose();
  };
  const searchKeys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!pages.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((selected + (event.key === 'ArrowDown' ? 1 : -1) + pages.length) % pages.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const page = pages[selected];
      if (page) choose(page);
    }
  };

  return (
    <div
      role="presentation"
      style={{ ...scrim, padding: narrow ? 0 : scrim.padding }}
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t('admin.find.title')}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.preventDefault();
          onKeyDown(event);
          if (event.key !== 'Tab') return;
          event.stopPropagation();
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            'input,button:not([tabindex="-1"])',
          );
          if (document.activeElement === controls.item(event.shiftKey ? 0 : controls.length - 1)) {
            event.preventDefault();
            controls.item(event.shiftKey ? controls.length - 1 : 0)?.focus();
          }
        }}
        style={{
          ...overlayCard,
          width: narrow ? '100%' : overlayCard.width,
          maxHeight: narrow ? '100dvh' : 'calc(100dvh - 2 * var(--space-6))',
          borderRadius: narrow ? 0 : overlayCard.borderRadius,
          padding: 'var(--space-4)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}
        >
          <h2 style={dialogTitle}>{t('admin.find.title')}</h2>
          <IconButton icon="x" label={t('admin.common.close')} onClick={onClose} />
        </div>
        <div
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', flexShrink: 0 }}
        >
          <label htmlFor={`${id}-query`} style={fieldLabel}>
            {t('admin.find.query')}
          </label>
          <input
            id={`${id}-query`}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={`${id}-pages`}
            aria-activedescendant={activeId}
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={searchKeys}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            style={controlStyle(focus, false, false)}
          />
        </div>
        <div
          id={`${id}-pages`}
          role="listbox"
          aria-label={t('admin.find.pages')}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-1)',
            overflow: 'auto',
            minHeight: 0,
          }}
        >
          {pages.map((page, position) => (
            <Button
              key={page.id}
              id={`${id}-${page.id}`}
              role="option"
              aria-selected={selected === position}
              tabIndex={-1}
              variant="ghost"
              icon={page.icon}
              fullWidth
              onClick={() => choose(page)}
              style={{
                justifyContent: 'flex-start',
                textAlign: 'start',
                flexShrink: 0,
                ...(selected === position ? { background: 'var(--surface-selected)' } : {}),
              }}
            >
              <span
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-1)',
                  minWidth: 0,
                  overflowWrap: 'anywhere',
                }}
              >
                <span>{page.label}</span>
                {page.section && <span style={captionText}>{page.section}</span>}
              </span>
            </Button>
          ))}
        </div>
        {!pages.length && (
          <p role="status" style={{ ...captionText, margin: 0 }}>
            {t('admin.find.empty')}
          </p>
        )}
      </div>
    </div>
  );
}
