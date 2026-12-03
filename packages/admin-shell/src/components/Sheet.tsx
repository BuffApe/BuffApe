// Sheet: the one overlay for a form or details.
import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { dialogTitle, overlayCard, scrim, useDialog } from './dialog.ts';
import { IconButton } from './IconButton.tsx';

export interface SheetProps {
  id?: string;
  title: string;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  manageFocus?: boolean;
  /** A line under the title (where the text comes from). */
  sub?: ReactNode;
  /** Read: text to read, at about 68 characters a line and the reading size, on any screen. */
  size?: 'form' | 'read';
}

const card: CSSProperties = {
  ...overlayCard,
  maxHeight: 'calc(100dvh - var(--space-6) * 2)',
};
const reading: CSSProperties = {
  ...card,
  // The measure plus the card's own padding: the text sets the width, not the page.
  width: 'calc(68ch + 2 * var(--space-6))',
  fontSize: 'var(--font-size-body-lg)',
};
const header: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  flexShrink: 0,
};
const focusRoom = 'calc(var(--focus-ring-width) + var(--focus-ring-gap))';
const body: CSSProperties = {
  minHeight: 0,
  overflowY: 'auto',
  padding: focusRoom,
  margin: `calc(-1 * ${focusRoom})`,
  scrollPadding: focusRoom,
};
const content: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
};
const actions: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 'var(--space-2)',
  flexWrap: 'wrap',
  flexShrink: 0,
};

type BodyProps = Pick<SheetProps, 'children'> & { hasFooter: boolean };

function SheetBody({ children, hasFooter }: BodyProps) {
  const region = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useLayoutEffect(() => {
    const el = region.current;
    const inner = contents.current;
    if (!el || !inner) return;
    const update = () => {
      const overflows = el.scrollHeight > el.clientHeight;
      setOverflow(overflows);
      setScrolled(overflows && el.scrollTop > 0);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(el);
    observer?.observe(inner);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, []);
  const boxShadow =
    [
      scrolled && 'inset 0 var(--border-width-hairline) 0 var(--border-hairline)',
      overflow &&
        hasFooter &&
        'inset 0 calc(-1 * var(--border-width-hairline)) 0 var(--border-hairline)',
    ]
      .filter(Boolean)
      .join(', ') || undefined;
  return (
    <div ref={region} tabIndex={overflow ? 0 : -1} style={{ ...body, boxShadow }}>
      <div ref={contents} style={content}>
        {children}
      </div>
    </div>
  );
}

/** The one overlay for a form or details: a centered dialog. */
export function Sheet({
  id,
  title,
  onClose,
  closeLabel,
  children,
  footer,
  manageFocus,
  sub,
  size = 'form',
}: SheetProps) {
  const t = useT();
  const { ref, onKeyDown } = useDialog(onClose, true, manageFocus);
  return (
    <div style={scrim} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={size === 'read' ? reading : card}
      >
        <div style={sub ? { ...header, alignItems: 'flex-start' } : header}>
          {sub ? (
            <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 'var(--space-1)' }}>
              <h2 style={dialogTitle}>{title}</h2>
              {sub}
            </div>
          ) : (
            <h2 style={dialogTitle}>{title}</h2>
          )}
          <IconButton icon="x" label={closeLabel ?? t('admin.common.close')} onClick={onClose} />
        </div>
        <SheetBody hasFooter={Boolean(footer)}>{children}</SheetBody>
        {footer && <div style={actions}>{footer}</div>}
      </div>
    </div>
  );
}
