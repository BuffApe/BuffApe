// What Sheet and ConfirmDialog share: focus and Escape handling, and the overlay styles.
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from 'react';

/**
 * Focus the dialog when it opens, and close it with Escape. A field marked `autoFocus` inside
 * keeps the focus it took on mount: only a dialog with nothing focused takes it for itself.
 */
export function useDialog(onClose?: () => void, trapFocus = false, manageFocus = true) {
  const ref = useRef<HTMLDivElement>(null);
  // Who had focus before: read while rendering, because an autofocused field takes focus on mount.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    if (manageFocus && dialog && !dialog.contains(document.activeElement)) dialog.focus();
    // Closed: hand focus back. (In development React also runs this cleanup while the dialog is
    // still open; then it must not move focus.)
    return () => {
      if (manageFocus && !dialog?.isConnected) opener?.focus?.();
    };
  }, [opener, manageFocus]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && onClose) {
      e.stopPropagation();
      onClose();
    } else if (trapFocus && e.key === 'Tab') {
      e.stopPropagation();
      wrapTab(e);
    }
  };
  return { ref, onKeyDown };
}

function wrapTab(event: KeyboardEvent<HTMLDivElement>) {
  const dialog = event.currentTarget;
  const stops = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]',
    ),
  )
    .filter(
      (node) =>
        node.tabIndex >= 0 &&
        !node.matches(':disabled') &&
        !node.closest('[inert]') &&
        node.getClientRects().length > 0 &&
        getComputedStyle(node).visibility === 'visible',
    )
    .sort(
      (a, b) => (a.tabIndex || Number.MAX_SAFE_INTEGER) - (b.tabIndex || Number.MAX_SAFE_INTEGER),
    );
  const active = document.activeElement;
  const edge = event.shiftKey ? stops[0] : stops.at(-1);
  if (active !== dialog && active !== edge && stops.length) return;
  event.preventDefault();
  const destination = event.shiftKey ? stops.at(-1) : stops[0];
  (destination ?? dialog).focus();
}

export const overlayCard: CSSProperties = {
  width: 'calc(var(--width-page) * 0.63)',
  maxWidth: '100%',
  boxSizing: 'border-box',
  background: 'var(--surface-overlay)',
  color: 'var(--text-body)',
  borderRadius: 'var(--radius-overlay)',
  boxShadow: 'var(--shadow-overlay)',
  padding: 'var(--space-6)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
  outline: 'none',
  animation: 'ac-rise var(--duration-base) var(--ease-emphasis)',
};

export const scrim: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 50,
  background: 'var(--surface-scrim)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'var(--space-6)',
};

export const dialogTitle: CSSProperties = {
  margin: 0,
  flex: 1,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-title)',
  lineHeight: 'var(--line-height-title)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
};
