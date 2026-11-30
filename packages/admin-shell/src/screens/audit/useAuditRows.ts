// The audit log's rows as the log shows them: an approved call's row names who asked (its actor,
// the call ran as them) and who approved it, by name. Operators by the operators list, API keys by
// theirs, an agent by its purpose; anyone else by their kind.
import type { AuditRow } from '@buffcore/contracts/audit';
import { useT } from '@buffcore/i18n/react';
import { useKeyNames, useLookup } from '../inbox/queue-lookup.ts';
import type { AuditLogRow } from './AuditActor.tsx';

export function useAuditRows(rows: readonly AuditRow[]): AuditLogRow[] {
  const t = useT();
  const l = useLookup();
  const keys = useKeyNames();
  const askedBy = (row: AuditRow) => {
    if (row.actorKind === 'operator') return l.operator(row.actorId);
    if (row.actorKind === 'client') return keys[row.actorId] ?? t('admin.inbox.caller.keyGone');
    if (row.actorKind === 'agent') return row.actorId;
    return t(`admin.actorKinds.${row.actorKind}`);
  };
  return rows.map((row) =>
    row.approvedBy
      ? { ...row, approval: { askedBy: askedBy(row), approvedBy: l.operator(row.approvedBy) } }
      : row,
  );
}
