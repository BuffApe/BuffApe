// What the passkey screens share: the state of a passkey prompt, the panel that waits for the
// browser's own window, and the banner that says it was closed or didn't work. Views only.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Icon } from '../../components/Icon.tsx';
import { bodyText } from '../../components/styles.ts';

/**
 * Where a passkey prompt stands: not started, the browser's window open, the window closed
 * before the person confirmed, or the browser or the server said no.
 */
export type PasskeyState = 'idle' | 'waiting' | 'cancelled' | 'failed';

/** Waiting for the browser's own prompt: nothing to type, a way to stop. */
export function PasskeyWaiting({ onCancel }: { onCancel: () => void }) {
  const t = useT();
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 'var(--space-3)',
        padding: 'var(--space-4) 0',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          padding: 'var(--space-4)',
          borderRadius: 'var(--radius-pill)',
          background: 'var(--brand-tint)',
          color: 'var(--brand-ink)',
          animation: 'ac-spin 2400ms linear infinite',
        }}
      >
        <Icon name="loader-circle" size="var(--icon-lg)" />
      </span>
      <strong style={{ ...bodyText, color: 'var(--text-strong)' }}>
        {t('admin.passkey.waitingTitle')}
      </strong>
      <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
        {t('admin.passkey.waitingBody')}
      </span>
      <Button variant="ghost" size="sm" onClick={onCancel}>
        {t('admin.passkey.cancelWait')}
      </Button>
    </div>
  );
}

/** "Closed before you confirmed" or "didn't work", with the way on that fits the sign-in. */
export function PasskeyProblem({
  state,
  product,
  mode,
  action,
}: {
  state: 'cancelled' | 'failed';
  product: string;
  /** `offer` points at the password below; `require` at getting back in. */
  mode: 'offer' | 'require';
  action?: ReactNode;
}) {
  const t = useT();
  const title =
    state === 'cancelled' ? t('admin.passkey.cancelledTitle') : t('admin.passkey.failedTitle');
  const key = `admin.passkey.${state}${mode === 'offer' ? 'Offer' : 'Require'}` as const;
  return (
    <Banner tone={state === 'failed' ? 'error' : 'attention'} title={title} action={action}>
      {t(key, { product })}
    </Banner>
  );
}
