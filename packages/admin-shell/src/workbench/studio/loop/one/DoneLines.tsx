// What is finished on the step, folded to one quiet line each under the card, and the second look
// reading the step, as a quiet line too: it never blocks the card.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../components/Button.tsx';
import { Icon } from '../../../../components/Icon.tsx';
import { bodyText } from '../../../../components/styles.ts';
import { tall } from './TurnCard.tsx';

export interface OneDone {
  key: string;
  /**
   * `unfixed`: the fix's turn ended failed; Try again sends the same fix. `auto`: Autopilot sent
   * the second look's findings to the step itself.
   */
  kind: 'answered' | 'auto' | 'fixed' | 'kept' | 'skipped' | 'unfixed';
  count: number;
  /** How long the fix took, once its turn ended. */
  seconds?: number;
}

const line = {
  ...bodyText,
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: 'var(--space-3)',
  minBlockSize: 'var(--target)',
  paddingInlineStart: 'var(--space-4)',
  color: 'var(--text-muted)',
} as const;

export function DoneLines({
  lines,
  agent,
  reviewing,
  onAgain,
  onRetry,
}: {
  lines: readonly OneDone[];
  /** The step agent's name, as the `auto` line says it. */
  agent?: string;
  /** Sends a failed fix again. */
  onRetry?: (key: string) => void;
  /** The second look is reading the step now. */
  reviewing?: boolean;
  /** Asks for a new second look; offered on the line of the last one answered. */
  onAgain?: () => void;
}) {
  const t = useT();
  if (lines.length === 0 && !reviewing) return null;
  const last = lines.findLast(
    (done) => done.kind === 'fixed' || done.kind === 'skipped' || done.kind === 'auto',
  );
  return (
    <ul
      aria-label={t('studio.one.done.label')}
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}
    >
      {lines.map((done) => (
        <li key={done.key} style={line}>
          <span
            style={{
              color: done.kind === 'unfixed' ? 'var(--error-ink)' : 'var(--success-ink)',
              display: 'inline-flex',
            }}
          >
            <Icon name={done.kind === 'unfixed' ? 'circle-alert' : 'check'} size="var(--icon-sm)" />
          </span>
          <span style={{ minInlineSize: 0 }}>
            {done.kind === 'fixed' && done.seconds !== undefined
              ? t('studio.one.done.fixedTime', { count: done.count, seconds: done.seconds })
              : t(`studio.one.done.${done.kind}`, { count: done.count, agent })}
          </span>
          {done.kind === 'unfixed' && onRetry && (
            <Button size="sm" variant="ghost" style={tall} onClick={() => onRetry(done.key)}>
              {t('admin.common.retry')}
            </Button>
          )}
          {done === last && !reviewing && onAgain && (
            <Button size="sm" variant="ghost" style={tall} onClick={onAgain}>
              {t('studio.one.look.again')}
            </Button>
          )}
        </li>
      ))}
      {reviewing && (
        <li role="status" style={line}>
          <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
            <Icon name="loader-circle" size="var(--icon-sm)" />
          </span>
          <span style={{ minInlineSize: 0 }}>{t('studio.one.look.running')}</span>
        </li>
      )}
    </ul>
  );
}
