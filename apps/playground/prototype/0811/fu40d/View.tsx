import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, retryAllowed, type Store } from './store.ts';

export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;

/** Props in, UI out. Only the local drawing supplies callbacks. */
export function RecoveryView({
  store: s,
  onAction,
}: {
  store: Store;
  onAction: (a: Action) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { operation: op } = s;
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu40.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu40.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu40.intro')}</p>
      </header>
      <Panel title={t('fu40.operation')}>
        <section style={stack} data-operation={op.id}>
          <strong>{t(`fu40.kind.${op.kind}`)}</strong>
          <code translate="no" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {op.kind === 'secret' ? '[redacted]' : op.target}
          </code>
          <span style={captionText}>{t('fu40.previous')}</span>
          <p style={{ margin: 0 }}>{t(`fu40.reason.${op.kind}`)}</p>
          <strong role="status" aria-live="polite" data-status={s.status}>
            {t(`fu40.status.${s.status}`)}
          </strong>
          {s.attempt > 0 && (
            <span>
              {t('fu40.attempt', { count: new Intl.NumberFormat(locale).format(s.attempt) })}
            </span>
          )}
          {s.status === 'refused' ? (
            <>
              <p id="recovery-help" style={{ margin: 0 }}>
                {t(`fu40.help.${op.kind}`)}
              </p>
              <div style={row}>
                {retryAllowed(s) && (
                  <Button
                    size="lg"
                    style={buttonStyle}
                    aria-describedby="recovery-help"
                    onClick={() => onAction({ type: 'retry', id: op.id })}
                  >
                    {t('fu40.retry')}
                  </Button>
                )}
                <Button
                  size="lg"
                  style={buttonStyle}
                  variant="secondary"
                  onClick={() => onAction({ type: 'continue', id: op.id })}
                >
                  {t('fu40.continue')}
                </Button>
              </div>
            </>
          ) : (
            <p style={{ margin: 0 }}>
              {t(
                s.status === 'retrying'
                  ? 'fu40.pending'
                  : s.status === 'succeeded'
                    ? 'fu40.success'
                    : 'fu40.skipped',
              )}
            </p>
          )}
        </section>
      </Panel>
    </main>
  );
}
