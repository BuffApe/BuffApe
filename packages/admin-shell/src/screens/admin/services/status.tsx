// A service's status in the console's honest service styles: Off is neutral, untested is grey and
// dashed (never green), a passed test is healthy and a failed one is down, each with its word.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { captionText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import { type ServiceRow, serviceState } from './types.ts';

export function ServiceStatusBadge({ row }: { row: Pick<ServiceRow, 'on' | 'lastTest'> }) {
  const t = useT();
  const state = serviceState(row);
  const label = t(`admin.services.status.${state}`);
  if (state === 'off') {
    return (
      <Badge tone="neutral" icon="power">
        {label}
      </Badge>
    );
  }
  const status = state === 'passed' ? 'healthy' : state === 'failed' ? 'down' : 'unknown';
  return <Badge status={status}>{label}</Badge>;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** When the last test ran and how it went, with the provider's reason when it failed. */
export function LastTest({ row }: { row: Pick<ServiceRow, 'lastTest'> }) {
  const t = useT();
  const f = useFormat();
  const test = row.lastTest;
  if (!test) return <span style={caption}>{t('admin.services.test.never')}</span>;
  const when = f.dateTime(test.at);
  return (
    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span>
        {test.ok
          ? t('admin.services.test.passedAt', { date: when })
          : t('admin.services.test.failedAt', { date: when })}
      </span>
      {!test.ok && test.reason && (
        <span translate="no" style={{ ...caption, overflowWrap: 'anywhere' }}>
          {test.reason}
        </span>
      )}
    </span>
  );
}
