// Status's backups: the last backup and the last restore test, each with when, how it went, why it
// failed, or that it is late. None yet is said plainly, never shown as healthy.
import { BACKUP_LATE_HOURS, type BackupKind } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { BackupCheck } from './status-types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const row = { display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' } as const;

/** Each kind's words: `backup` (the last backup) and `test` (the last restore test). */
const WORD: Record<BackupKind, 'backup' | 'test'> = { backup: 'backup', restore_test: 'test' };

/** "Last backup" or "Last restore test". */
export const backupLabel = (kind: BackupKind) =>
  `admin.ops.status.backups.${kind === 'backup' ? 'last' : 'test'}`;

function useLines(checkedAt: string) {
  const t = useT();
  const f = useFormat();
  return (run: BackupCheck): string[] => {
    if (run.status === 'degraded') {
      const days = Math.round(BACKUP_LATE_HOURS[run.kind] / 24);
      return [t('admin.ops.status.backups.late', { days, count: days })];
    }
    if (run.status !== 'down') return [];
    return [
      t(`admin.ops.status.backups.reason.${run.reason ?? 'failed'}`),
      run.lastOkAt
        ? t('admin.ops.status.backups.lastOk', { date: f.ago(run.lastOkAt, checkedAt) })
        : t(`admin.ops.status.backups.${WORD[run.kind]}NeverOk`),
    ];
  };
}

function Run({ run, checkedAt }: { run: BackupCheck; checkedAt: string }) {
  const t = useT();
  const f = useFormat();
  const lines = useLines(checkedAt);
  const word = WORD[run.kind];
  if (!run.lastRunAt) {
    return (
      <span style={row}>
        <Badge status="unknown">{t(`admin.ops.status.backups.${word}Never`)}</Badge>
      </span>
    );
  }
  const badge =
    run.status === 'down'
      ? t(`admin.ops.status.backups.${word}Failed`)
      : run.status === 'degraded'
        ? t('admin.ops.status.backups.lateBadge')
        : t(`admin.ops.status.backups.${word}Ok`);
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
      <span style={row}>
        <Badge status={run.status}>{badge}</Badge>
        <span style={caption}>{f.ago(run.lastRunAt, checkedAt)}</span>
      </span>
      {lines(run).map((line) => (
        <span key={line} style={caption}>
          {line}
        </span>
      ))}
    </span>
  );
}

/** Each run's time as its age when the checks ran (`checkedAt`). */
export function BackupsPanel({
  backups,
  checkedAt,
}: {
  backups: readonly BackupCheck[];
  checkedAt: string;
}) {
  const t = useT();
  return (
    <Panel title={t('admin.ops.status.backups.title')}>
      <KV
        items={backups.map((run) => [
          t(backupLabel(run.kind)),
          <Run key={run.kind} run={run} checkedAt={checkedAt} />,
        ])}
      />
      <span style={caption}>{t('admin.ops.status.backups.help')}</span>
    </Panel>
  );
}
