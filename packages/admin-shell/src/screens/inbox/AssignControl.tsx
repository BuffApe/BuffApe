// Who an open item is assigned to, with the buttons to take it or let it go. A view.
import type { InboxRow } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { captionText } from '../../components/styles.ts';
import { type Names, useAssigneeLabel } from './labels.ts';

export interface AssignControlProps {
  item: InboxRow;
  meId: string;
  names: Names;
  /** Assign to this person, or to nobody (`null`). */
  onAssign: (assigneeId: string | null) => void;
}

export function AssignControl({ item, meId, names, onAssign }: AssignControlProps) {
  const t = useT();
  const label = useAssigneeLabel();
  // A resolved item needs nobody.
  if (item.status === 'resolved') return null;
  return (
    <span style={{ display: 'inline-flex', gap: 'var(--space-2)', alignItems: 'center' }}>
      <span style={captionText}>
        {t('admin.inbox.assignee.label', { name: label(item.assigneeId, meId, names) })}
      </span>
      {item.assigneeId !== meId && (
        <Button size="sm" variant="secondary" icon="user-plus" onClick={() => onAssign(meId)}>
          {t('admin.inbox.assign.action')}
        </Button>
      )}
      {item.assigneeId && (
        <Button size="sm" variant="ghost" onClick={() => onAssign(null)}>
          {t('admin.inbox.unassign.action')}
        </Button>
      )}
    </span>
  );
}
