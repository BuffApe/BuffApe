import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import type { FrameCause } from './prototype-bridge.ts';

export type AppStatus =
  | 'loading'
  | 'stopped'
  | 'missing'
  | 'failed'
  | 'blocked'
  | 'refused'
  | 'cookies'
  | 'silent'
  | 'reply';
export const homeStack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const homeButton = {
  overflowWrap: 'anywhere',
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
} as const;
export const homeLink = {
  color: 'var(--brand-ink)',
  overflowWrap: 'anywhere',
  minBlockSize: 'var(--control-lg)',
  display: 'inline-flex',
  alignItems: 'center',
} as const;
export const homeLine = {
  minInlineSize: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

export function OpenPrototypeApp({
  href,
  compact,
  onOpen,
}: {
  href: string;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const label = t('studio.prototype.open');
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onOpen}
      title={compact ? label : undefined}
      style={{ ...homeLink, minInlineSize: 0 }}
    >
      <span style={compact ? homeLine : undefined}>{label}</span>
    </a>
  );
}

/** Preparing a request has no agent or write callback. */
export function PrototypeUnavailable({
  status,
  href,
  product,
  onDev,
  onOpen,
  quiet,
  cause,
}: {
  status: AppStatus;
  href?: string;
  product: string;
  onDev?: () => void;
  onOpen?: () => void;
  quiet?: boolean;
  /** Why the studio refused the app's reply (status `reply`). */
  cause?: FrameCause;
}) {
  const t = useT();
  const [prepared, prepare] = useState(false);
  return (
    <Panel title={t(`studio.prototype.status.${status}`)}>
      <section
        data-app-status={status}
        style={{ ...homeStack, minBlockSize: 'calc(var(--space-6) * 6)', alignContent: 'center' }}
        aria-busy={status === 'loading'}
      >
        <p
          role={
            ['failed', 'blocked', 'refused', 'silent', 'reply'].includes(status)
              ? 'alert'
              : 'status'
          }
          style={{ margin: 0 }}
        >
          {status === 'reply' && cause
            ? t(`studio.prototype.cause.${cause.code}`, {
                length: cause.length ?? 0,
                limit: cause.limit ?? 0,
                seen: cause.seen ?? '',
                expected: cause.expected ?? '',
              })
            : t(`studio.prototype.reason.${status}`)}
        </p>
        {status === 'stopped' && onDev && (
          <Button
            size="lg"
            variant={quiet ? 'secondary' : undefined}
            style={homeButton}
            onClick={onDev}
          >
            {t('studio.prototype.dev')}
          </Button>
        )}
        {status === 'missing' &&
          (prepared ? (
            <label style={homeStack}>
              {t('studio.prototype.prepared')}
              <textarea
                readOnly
                value={t('studio.prototype.request', { name: product })}
                style={{
                  font: 'inherit',
                  color: 'var(--text-body)',
                  background: 'var(--surface-panel)',
                  maxInlineSize: '100%',
                }}
              />
            </label>
          ) : (
            <Button
              size="lg"
              variant={quiet ? 'secondary' : undefined}
              style={homeButton}
              onClick={() => prepare(true)}
            >
              {t('studio.prototype.ask')}
            </Button>
          ))}
        {href && !['missing', 'stopped', 'loading'].includes(status) && (
          <OpenPrototypeApp href={href} onOpen={onOpen} />
        )}
      </section>
    </Panel>
  );
}
