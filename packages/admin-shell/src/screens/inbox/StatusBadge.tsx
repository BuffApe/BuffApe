// An inbox item's status as a badge: open items ask for attention, resolved ones are done.
import type { InboxRow } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';

export function StatusBadge({ status }: { status: InboxRow['status'] }) {
  const t = useT();
  return status === 'open' ? (
    <Badge tone="attention" icon="clock">
      {t('admin.inbox.status.open')}
    </Badge>
  ) : (
    <Badge tone="success" icon="circle-check">
      {t('admin.inbox.status.resolved')}
    </Badge>
  );
}
