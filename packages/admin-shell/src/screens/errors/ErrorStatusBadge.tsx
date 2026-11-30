// The status of an error group as a badge.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import type { Tone } from '../../components/tone.ts';
import type { ErrorStatus } from './types.ts';

const STATUS_TONE: Record<ErrorStatus, Tone> = {
  open: 'error',
  resolved: 'success',
  ignored: 'neutral',
};

export function ErrorStatusBadge({ status }: { status: ErrorStatus }) {
  const t = useT();
  const icon = status === 'open' ? 'circle-alert' : status === 'resolved' ? 'circle-check' : 'x';
  return (
    <Badge tone={STATUS_TONE[status]} icon={icon}>
      {t(`admin.errors.status.${status}`)}
    </Badge>
  );
}
