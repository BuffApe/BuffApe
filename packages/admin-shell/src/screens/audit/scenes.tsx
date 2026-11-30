// Admin › Audit log for prototype scenes (E5): the log as the console shows it, where an approved
// call's row names who asked and who approved. Exported through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import { Page } from '../../components/Page.tsx';
import { AuditLogView } from '../AuditLog.tsx';
import type { AuditLogRow } from './AuditActor.tsx';

export type { AuditLogRow };

export interface AuditLogSceneProps {
  rows: readonly AuditLogRow[];
}

/** The audit log with no filters, inside its page. */
export function AuditLogScene({ rows }: AuditLogSceneProps) {
  const t = useT();
  return (
    <Page audit={false} title={t('admin.rail.audit')} sub={t('admin.audit.sub')}>
      <AuditLogView rows={rows} filters={{}} onFilters={() => {}} />
    </Page>
  );
}
