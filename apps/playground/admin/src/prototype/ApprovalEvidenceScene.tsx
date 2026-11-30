// Synthetic evidence only. React elements are composed here, never serialized in scene data.
import { KV } from '@buffcore/admin-shell';
import { ApprovalsScene, type ApprovalsSceneProps } from '@buffcore/admin-shell/prototype';
import { useT } from '@buffcore/i18n/react';

export interface ApprovalEvidenceSceneProps extends Omit<ApprovalsSceneProps, 'evidence'> {
  evidenceFacts?: readonly { id: string; fact: string; value: string }[];
}

function Evidence({ facts }: { facts: NonNullable<ApprovalEvidenceSceneProps['evidenceFacts']> }) {
  const t = useT();
  return (
    <section
      aria-label={t('admin.approvals.evidence')}
      style={{ display: 'grid', gap: 'var(--space-3)' }}
    >
      <strong
        style={{
          color: 'var(--text-strong)',
          fontSize: 'var(--font-size-body)',
          fontWeight: 'var(--weight-semibold)',
        }}
      >
        {t('admin.approvals.evidence')}
      </strong>
      <KV items={facts.map((fact) => [fact.fact, fact.value] as const)} />
    </section>
  );
}

export function ApprovalEvidenceScene({ evidenceFacts, ...props }: ApprovalEvidenceSceneProps) {
  return (
    <ApprovalsScene {...props} evidence={evidenceFacts && <Evidence facts={evidenceFacts} />} />
  );
}
