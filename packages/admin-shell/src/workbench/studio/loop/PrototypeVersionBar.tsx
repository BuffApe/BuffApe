import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import type { OnePress } from '../../app/usePrototypeApproveAll.ts';
import { usePrototypeNarrow } from '../frame/layout.ts';
import { ApprovalSignatures } from './ApprovalSignatures.tsx';
import type { PrototypePageProps } from './PrototypePage.tsx';
import { canApprove, type ProtoView } from './protoView.ts';
import { snapshotProblemsId } from './SnapshotProblems.tsx';

export type PrototypeChecks =
  | { phase: 'reading' | 'running' | 'unavailable' }
  | { phase: 'failed'; count?: number; fixing?: boolean };

type Props = Pick<PrototypePageProps, 'sample' | 'onApprove' | 'onCompare'> & {
  view: ProtoView;
  checks?: PrototypeChecks;
  /** One press saves, checks, records and approves; absent, Approve waits for those by hand. */
  one?: OnePress;
  onProblems?: () => void;
};

export function PrototypeVersionBar({
  sample,
  view,
  checks,
  one,
  onApprove,
  onCompare,
  onProblems,
}: Props) {
  const t = useT();
  const narrow = usePrototypeNarrow();
  const reasonId = useId();
  const { approvedVersion: approved, latest, version } = view;
  const target = version || latest;
  const prior =
    (approved !== target ? approved : undefined) ??
    sample.proto.versions.find((entry) => entry.v !== target)?.v;
  const compare = onCompare && prior && target && (() => onCompare(prior, target));
  const line = one?.stage ? t(`simple.one.${one.stage}`) : versionLine(view, checks, t);
  const readyLink = !checks && target === latest && latest !== approved && !!compare;
  const buttonStyle = narrow ? { flex: 1 } : undefined;
  const label = t('simple.bar.approve');
  const showApprove = !view.reviewOnly && !view.approved;
  const failed = checks?.phase === 'failed';
  const why = one?.running
    ? undefined
    : view.needsRight
      ? t('studio.prototype.why.right')
      : view.approvalResult?.busy
        ? t('studio.loop.design.approving')
        : (approvalReason(view, checks, t, !!one) ??
          (!onApprove ? t('studio.loop.planning.why.unavailable') : undefined));
  // A stopped press says why in words; Approve stays open to try again.
  const stopped = one?.stop && one.stop !== 'failed' ? t(`simple.one.stop.${one.stop}`) : undefined;
  const caption = showApprove && (narrow || failed) ? why : stopped;
  const problemAction = failed && onProblems;
  return (
    <section
      data-prototype-focus-group
      aria-label={t('simple.bar')}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-2) var(--space-3)',
        padding: 'var(--space-2) var(--space-4)',
        background: 'var(--surface-page)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      {readyLink ? (
        <Button
          data-prototype-trigger="compare"
          variant="ghost"
          iconEnd="chevron-right"
          onClick={compare}
          aria-label={t('simple.bar.compare.open', { approved: prior, ready: latest })}
          style={{
            flex: narrow ? '1 1 100%' : undefined,
            justifyContent: 'flex-start',
            paddingInlineStart: 0,
          }}
        >
          <strong>{line}</strong>
        </Button>
      ) : (
        <strong
          role="status"
          style={{ color: 'var(--text-strong)', flex: narrow ? '1 1 100%' : 1 }}
        >
          {line}
        </strong>
      )}
      {readyLink && !narrow && <span style={{ flex: 1 }} />}
      <Button
        data-prototype-trigger="compare"
        variant="secondary"
        style={buttonStyle}
        disabled={!compare}
        title={!compare ? t('studio.prototype.why.compare') : undefined}
        onClick={compare || undefined}
        aria-pressed={!!view.compare}
      >
        {t('simple.bar.compare')}
      </Button>
      {showApprove && (
        <Button
          style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', ...buttonStyle }}
          aria-describedby={caption ? reasonId : undefined}
          disabled={!!why || !onApprove}
          loading={view.approvalResult?.busy || one?.running}
          onClick={onApprove}
        >
          {why && !caption ? t('simple.bar.disabled', { label, reason: why }) : label}
        </Button>
      )}
      {(caption || problemAction) && (
        <div
          style={{
            ...captionText,
            flex: '1 1 100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: narrow ? 'flex-start' : 'flex-end',
            flexWrap: 'wrap',
            gap: 'var(--space-2)',
          }}
        >
          {caption && <span id={reasonId}>{caption}</span>}
          {problemAction && (
            <Button
              variant="ghost"
              size="sm"
              icon="eye"
              aria-controls={snapshotProblemsId}
              style={narrow ? { minBlockSize: 'var(--target)' } : undefined}
              onClick={problemAction}
            >
              {t('simple.action.see')}
            </Button>
          )}
        </div>
      )}
      <ApprovalSignatures rule={view.signatures} />
      {view.approvalResult?.output && (
        <span role="status" style={{ ...captionText, flexBasis: '100%', whiteSpace: 'pre-wrap' }}>
          {view.approvalResult.output}
        </span>
      )}
    </section>
  );
}

function versionLine(
  view: ProtoView,
  checks: PrototypeChecks | undefined,
  t: ReturnType<typeof useT>,
) {
  const { approvedVersion: approved, latest: ready, waiting } = view;
  if (checks?.phase === 'reading') return t('simple.bar.reading');
  if (checks?.phase === 'unavailable') return t('simple.bar.unavailable');
  if (checks?.phase === 'running') return t('simple.bar.running');
  if (checks?.phase === 'failed') {
    if (checks.count && checks.fixing && ready)
      return t('simple.bar.fixing', { ready, count: checks.count });
    return checks.count
      ? t('simple.line.found', { count: checks.count })
      : t('simple.bar.failedOnce');
  }
  if (view.version && view.version !== ready)
    return t('simple.bar.selected', { version: view.version });
  if (waiting && approved) {
    if (waiting.closed) return t('studio.prototype.closed', { version: waiting.version, approved });
    return t('studio.prototype.waiting', {
      version: waiting.version,
      count: waiting.count,
      approved,
    });
  }
  if (approved && ready && approved !== ready) return t('simple.bar.ready', { approved, ready });
  if (approved) return t('simple.bar.approved', { approved });
  if (ready) return t('simple.bar.first', { ready });
  return t('simple.bar.empty');
}

function approvalReason(
  view: ProtoView,
  checks: PrototypeChecks | undefined,
  t: ReturnType<typeof useT>,
  onePress = false,
) {
  const { approvedVersion: approved, latest, waiting } = view;
  if (view.approvalWhy) return view.approvalWhy;
  if (checks?.phase === 'reading') return t('simple.bar.reading');
  if (checks?.phase === 'unavailable') return t('simple.bar.why.source');
  if (checks?.phase === 'running') return t('simple.bar.running');
  if (checks?.phase === 'failed') return t('simple.bar.why.fixing');
  if (!canApprove(view) && approved) {
    if (view.newest && waiting?.closed)
      return t('studio.prototype.closed', { version: waiting.version, approved });
    if (latest) return t('studio.prototype.why.older', { latest, approved });
  }
  // One press does the save, the check and the version itself: none of them holds Approve.
  if (onePress) return;
  if (view.record?.saved === false) return view.record.why ?? t('studio.loop.planning.why.save');
  if (view.record?.busy) return t('studio.loop.design.recording');
  if (!view.version) return t('studio.prototype.why.approve');
}
