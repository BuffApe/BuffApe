// Who acted, in an audit row: the actor's kind and ID; for an approved call (E5), the person who
// asked, by name (the call ran as them), and the person who approved it beside them.
import type { AuditRow } from '@buffcore/contracts/audit';
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../components/Icon.tsx';
import { captionText, monoText } from '../../components/styles.ts';

/** An audit row as the log shows it: an approved call's names beside it, when the row has one. */
export interface AuditLogRow extends AuditRow {
  /** Who asked (the row's actor) and who approved, by name. */
  approval?: { askedBy: string; approvedBy: string };
}

const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;
const clipped = {
  ...captionText,
  ...monoText,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;
const approved = {
  ...captionText,
  fontWeight: 'var(--weight-regular)',
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-1)',
} as const;

export function AuditActor({ row }: { row: AuditLogRow }) {
  const t = useT();
  return (
    <span style={stack}>
      <span>{t(`admin.actorKinds.${row.actorKind}`)}</span>
      {row.approval ? (
        <>
          <span style={{ color: 'var(--text-strong)' }}>
            {t('admin.approvals.audit.askedBy', { name: row.approval.askedBy })}
          </span>
          <span style={approved}>
            <Icon name="check" size="var(--icon-sm)" />
            {t('admin.approvals.audit.approvedBy', { name: row.approval.approvedBy })}
          </span>
        </>
      ) : (
        <span style={clipped} title={row.actorId}>
          {row.actorId}
        </span>
      )}
    </span>
  );
}
