// Words and small pieces the generation views share: a run's status, an item's QA result, its
// code checks and why its tries failed. Shown in Content › Runs, set review and provenance.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import type { IconName } from '../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import type { CheckResult, ItemQa, QaResult, RunStatus, TryReason } from './generation-types.ts';

const STATUS: Record<RunStatus, [Tone, IconName]> = {
  queued: ['neutral', 'clock'],
  running: ['info', 'loader-circle'],
  done: ['success', 'circle-check'],
  cancelled: ['neutral', 'x'],
  failed: ['error', 'circle-alert'],
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const t = useT();
  const [tone, icon] = STATUS[status];
  return (
    <Badge tone={tone} icon={icon}>
      {t(`admin.generation.status.${status}`)}
    </Badge>
  );
}

const RESULT: Record<QaResult, [Tone, IconName]> = {
  working: ['info', 'loader-circle'],
  passed: ['success', 'circle-check'],
  regenerated: ['success', 'refresh-cw'],
  flagged: ['attention', 'triangle-alert'],
  unchecked: ['neutral', 'info'],
};

export function QaResultBadge({ result }: { result: QaResult }) {
  const t = useT();
  const [tone, icon] = RESULT[result];
  return (
    <Badge tone={tone} icon={icon}>
      {t(`admin.generation.result.${result}`)}
    </Badge>
  );
}

/** The code checks on the last try: each code, ticked or with a warning. */
export function CheckBadges({ checks }: { checks: readonly CheckResult[] }) {
  const t = useT();
  if (checks.length === 0) return <span style={captionText}>{t('admin.generation.noChecks')}</span>;
  return (
    <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
      {checks.map((c) => (
        <Badge
          key={c.code}
          tone={c.reason ? 'attention' : 'neutral'}
          icon={c.reason ? 'triangle-alert' : 'check'}
        >
          <span translate="no" style={monoText}>
            {c.code}
          </span>
        </Badge>
      ))}
    </span>
  );
}

/** Why each failed try failed, oldest first: "Try 1: …". */
export function TryReasons({ reasons }: { reasons: readonly TryReason[] }) {
  const t = useT();
  if (reasons.length === 0) return null;
  return (
    <ul
      style={{
        margin: 0,
        paddingInlineStart: 'var(--space-5)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-1)',
      }}
    >
      {reasons.map((r) => (
        <li key={`${r.attempt}:${r.text}`} style={bodyText}>
          <b>{t('admin.generation.try', { attempt: r.attempt })}</b> {r.text}
        </li>
      ))}
    </ul>
  );
}

/** An item's result, tries, checks and reasons, or the note it regenerates with. */
export function ItemQaBlock({ qa }: { qa: ItemQa }) {
  const t = useT();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <span
        style={{
          ...captionText,
          display: 'flex',
          gap: 'var(--space-2)',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <QaResultBadge result={qa.result} />
        {t('admin.generation.tries', { attempts: qa.attempts })}
        <CheckBadges checks={qa.checks} />
      </span>
      {qa.note ? (
        <span style={bodyText}>{t('admin.generation.qa.regenerating', { note: qa.note })}</span>
      ) : (
        <TryReasons reasons={qa.reasons} />
      )}
    </div>
  );
}
