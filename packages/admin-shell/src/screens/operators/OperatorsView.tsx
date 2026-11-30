// The operators list, and the selected operator's details below it. Views only: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DataList } from '../../components/DataList.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat, useRoleLabel } from '../../hooks.ts';
import { OperatorDetail } from './OperatorDetail.tsx';
import type { Operator, Status } from './types.ts';

export interface OperatorsViewProps {
  operators: readonly Operator[];
  availableRoles: readonly string[];
  selfId: string;
  selectedId?: string | undefined;
  onSelect: (userId: string) => void;
  onSaveRoles: (operator: Operator, roles: string[]) => void;
  onSetStatus: (operator: Operator, status: Status) => void;
  /** Present while passkeys are required (`signIn.operators.passkeys: 'require'`). */
  onResetSignIn?: (operator: Operator) => void;
  /** Each operator's passkey count by user ID, for the reset panel. */
  passkeyCounts?: Readonly<Record<string, number>>;
}

export function OperatorsView({
  operators,
  availableRoles,
  selfId,
  selectedId,
  onSelect,
  onSaveRoles,
  onSetStatus,
  onResetSignIn,
  passkeyCounts,
}: OperatorsViewProps) {
  const t = useT();
  const f = useFormat();
  const roleLabel = useRoleLabel();
  const selected = operators.find((o) => o.userId === selectedId);
  return (
    <>
      <DataList
        label={t('admin.operators.listLabel')}
        cols={[
          { k: t('admin.operators.cols.operator'), w: 'minmax(0,2fr)' },
          { k: t('admin.operators.cols.roles'), w: 'minmax(0,1.5fr)' },
          { k: t('admin.operators.cols.twoStep') },
          { k: t('admin.operators.cols.lastActive') },
          { k: t('admin.operators.cols.status') },
        ]}
        rows={operators.map((o) => ({
          id: o.userId,
          cells: [
            {
              v: o.name || o.email,
              el: (
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span>{o.name || o.email}</span>
                  <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                    {o.email}
                  </span>
                </span>
              ),
            },
            {
              v: o.roles.join(' '),
              el: (
                <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                  {o.roles.map((r) => (
                    <Chip key={r} size="sm" tone="brand">
                      {roleLabel(r)}
                    </Chip>
                  ))}
                </span>
              ),
            },
            {
              v: o.twoFactorEnabled ? 1 : 0,
              el: o.twoFactorEnabled ? (
                <Badge tone="success" icon="shield-check">
                  {t('admin.operators.twoStepOn')}
                </Badge>
              ) : (
                <Badge tone="attention" icon="triangle-alert">
                  {t('admin.operators.twoStepOff')}
                </Badge>
              ),
            },
            {
              v: o.lastActiveAt ? f.dateTime(o.lastActiveAt) : t('admin.operators.never'),
              sort: o.lastActiveAt ?? '',
            },
            {
              v: o.status,
              el: (
                <Badge tone={o.status === 'active' ? 'success' : 'neutral'}>
                  {t(`admin.operators.status.${o.status}`)}
                </Badge>
              ),
            },
          ],
        }))}
        onRow={(r) => onSelect(r.id)}
        selected={selectedId}
        empty={t('admin.operators.empty')}
      />
      {selected ? (
        <OperatorDetail
          key={selected.userId}
          operator={selected}
          availableRoles={availableRoles}
          isSelf={selected.userId === selfId}
          onSaveRoles={onSaveRoles}
          onSetStatus={onSetStatus}
          {...(onResetSignIn ? { onResetSignIn } : {})}
          {...(passkeyCounts?.[selected.userId] !== undefined
            ? { passkeys: passkeyCounts[selected.userId] }
            : {})}
        />
      ) : (
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t('admin.operators.selectHint')}
        </span>
      )}
    </>
  );
}
