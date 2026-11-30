import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useState } from 'react';
import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';
import { dialogTitle, overlayCard, scrim, useDialog } from './dialog.ts';
import { Icon } from './Icon.tsx';
import { bodyText, captionText } from './styles.ts';

export interface ConfirmDialogProps {
  title: string;
  /** Exactly what will change, one line each. */
  changes: readonly string[];
  /** How to undo it (or that it can't be undone). */
  undo?: string;
  /** Every operator write is recorded in the audit log. */
  recorded?: boolean;
  ok: string;
  cancel?: string;
  danger?: boolean;
  busy?: boolean;
  /** Why the write failed, shown in the dialog so the operator can try again. */
  error?: string;
  /** A choice that belongs to the change (the `apps` switch's "back by"), under what changes. */
  children?: ReactNode;
  onOk: () => void;
  onCancel: () => void;
}

/** Every write states what will change, how to undo it, and that it is recorded. */
export function ConfirmDialog({
  title,
  changes,
  undo,
  recorded = true,
  ok,
  cancel,
  danger = false,
  busy = false,
  error,
  children,
  onOk,
  onCancel,
}: ConfirmDialogProps) {
  const t = useT();
  const close = busy ? undefined : onCancel;
  const { ref, onKeyDown } = useDialog(close);
  return (
    <div style={scrim} onPointerDown={(e) => e.target === e.currentTarget && close?.()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={overlayCard}
      >
        <h2 style={dialogTitle}>{title}</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <span style={captionText}>{t('admin.confirm.changes')}</span>
          <ul
            style={{
              margin: 0,
              paddingInlineStart: 'var(--space-5)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-1)',
            }}
          >
            {changes.map((x) => (
              <li key={x} style={bodyText}>
                {x}
              </li>
            ))}
          </ul>
        </div>
        {children}
        {undo && (
          <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
            <b>{t('admin.confirm.undo')}</b> {undo}
          </span>
        )}
        {recorded && (
          <span
            style={{
              ...captionText,
              fontWeight: 'var(--weight-regular)',
              display: 'inline-flex',
              gap: 'var(--space-2)',
              alignItems: 'center',
            }}
          >
            <Icon name="file-text" size="var(--icon-sm)" />
            {t('admin.confirm.recorded')}
          </span>
        )}
        {error && <Banner tone="error">{error}</Banner>}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 'var(--space-2)',
            flexWrap: 'wrap',
          }}
        >
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancel ?? t('admin.common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onOk} loading={busy}>
            {ok}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface ConfirmSpec {
  title: string;
  changes: readonly string[];
  undo?: string;
  ok: string;
  danger?: boolean;
  /** The write. Its error stays in the dialog; success closes it. */
  run: () => Promise<unknown>;
  /** What to tell the operator after it worked. */
  done?: string;
}

/**
 * Ask before every write: `ask({ title, changes, undo, ok, run })`. Render `dialog` and
 * `notice` where the screen wants them.
 */
export function useConfirm(describeError: (error: unknown) => string) {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string | null>(null);

  const close = () => {
    setSpec(null);
    setError(undefined);
  };
  const ok = async () => {
    if (!spec) return;
    setBusy(true);
    setError(undefined);
    try {
      await spec.run();
      setNotice(spec.done ?? null);
      close();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const dialog: ReactNode = spec ? (
    <ConfirmDialog
      title={spec.title}
      changes={spec.changes}
      ok={spec.ok}
      busy={busy}
      onOk={ok}
      onCancel={close}
      {...(spec.undo ? { undo: spec.undo } : {})}
      {...(spec.danger ? { danger: true } : {})}
      {...(error ? { error } : {})}
    />
  ) : null;

  const noticeBanner: ReactNode = notice ? (
    <Banner tone="success" onDismiss={() => setNotice(null)}>
      {notice}
    </Banner>
  ) : null;

  return {
    ask: (next: ConfirmSpec) => {
      setError(undefined);
      setSpec(next);
    },
    dialog,
    notice: noticeBanner,
  };
}
