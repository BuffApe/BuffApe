// The desktop rail becomes a modal drawer on a phone, leaving the page its full width.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useEffect, useRef } from 'react';
import { IconButton } from '../components/IconButton.tsx';
import { Rail, type RailProps } from '../components/Rail.tsx';
import { bodyText } from '../components/styles.ts';
import { PHONE_BELOW, useNarrow } from '../use-narrow.ts';

function PhoneRail({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    // jsdom has no modal API; the browser tests exercise native focus containment and Escape.
    dialog?.showModal?.();
    return () => {
      dialog?.close?.();
      if (!dialog?.isConnected) document.getElementById('ac-rail-toggle')?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ac-rail-drawer"
      aria-label={t('admin.rail.label')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons =
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const edge = buttons.item(event.shiftKey ? 0 : buttons.length - 1);
        if (document.activeElement === edge) {
          event.preventDefault();
          buttons.item(event.shiftKey ? buttons.length - 1 : 0)?.focus();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        inlineSize: '100%',
        blockSize: '100dvh',
        maxInlineSize: 'none',
        maxBlockSize: 'none',
        margin: 0,
        padding: 0,
        border: 0,
        background: 'transparent',
        color: 'var(--text-body)',
      }}
    >
      <div
        style={{
          inlineSize: 'min(var(--width-rail), calc(100% - var(--control-md)))',
          blockSize: '100%',
          display: 'grid',
          gridTemplateRows: 'auto minmax(0,1fr)',
          background: 'var(--surface-page)',
          boxShadow: 'var(--shadow-overlay)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            paddingInline: 'var(--space-3)',
            minHeight: 'var(--control-xl)',
            borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
          }}
        >
          <strong style={{ ...bodyText, flex: 1 }}>{t('admin.rail.label')}</strong>
          <IconButton icon="x" label={t('admin.frame.collapseRail')} onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Shared by the live console and its rail scenes. No saved choice changes on resize. */
export function ShellRail({ onClose, ...props }: RailProps & { onClose: () => void }) {
  const narrow = useNarrow(PHONE_BELOW);
  return (
    <div id="ac-admin-rail" style={{ height: '100%' }}>
      {narrow ? (
        !props.collapsed && (
          <PhoneRail onClose={onClose}>
            <Rail
              {...props}
              collapsed={false}
              style={{ width: '100%' }}
              onGo={(id) => {
                props.onGo(id);
                onClose();
              }}
            />
          </PhoneRail>
        )
      ) : (
        <Rail {...props} />
      )}
    </div>
  );
}
