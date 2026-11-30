// Safety, Support, AI drafts and Alerts for prototype scenes (v0.6, version P1): the lists, a flag
// (with the product's panel, and asking before a decision), a report (a reply written by hand, asked
// first; S18b), and a draft (asking before it runs or is rejected). Development only: exported
// through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import type { ConfirmWords } from '../content/confirms.ts';
import { AlertsView } from './AlertsView.tsx';
import { DraftsView } from './DraftsView.tsx';
import { DraftView } from './DraftView.tsx';
import type { DecisionDraft } from './FlagDecision.tsx';
import { FlagView } from './FlagView.tsx';
import { useQueueConfirms } from './queue-confirms.ts';
import type { DraftDetail, FlagDetail, ReportDetail } from './queue-types.ts';
import { ReportView } from './ReportView.tsx';
import { SafetyView } from './SafetyView.tsx';
import { SupportView } from './SupportView.tsx';

export type * from './queue-types.ts';
export { AlertsView, DraftsView, ReportView, SafetyView, SupportView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

function Asking({
  words,
  busy,
  error,
}: {
  words: ConfirmWords;
  busy?: boolean | undefined;
  error?: string | undefined;
}) {
  return (
    <ConfirmDialog
      title={words.title}
      changes={words.changes}
      ok={words.ok}
      {...(words.undo ? { undo: words.undo } : {})}
      {...(busy ? { busy } : {})}
      {...(error ? { error } : {})}
      onOk={noop}
      onCancel={noop}
    />
  );
}

export interface ReportSceneProps {
  report: ReportDetail;
  /** The reply written so far. */
  reply?: string;
  /** The note written so far, to close it without a reply. */
  note?: string;
  /** Sending it: asking first, sending, or refused because nobody can be emailed. */
  sending?: 'asking' | 'busy' | 'unreachable';
  /** Just sent: the notice over the replied report. */
  sent?: boolean;
}

/** A report's page with "Write a reply" where no draft waits, and the question before sending. */
export function ReportScene({ report, reply = '', note = '', sending, sent }: ReportSceneProps) {
  const t = useT();
  const confirms = useQueueConfirms();
  const words = confirms.replyReport(report);
  return (
    <ReportView
      report={report}
      onBack={noop}
      onOpenDraft={noop}
      write={{ text: reply, onText: noop, onSend: noop }}
      close={{ note, onNote: noop, onClose: noop }}
      notice={sent && <Banner tone="success">{words.done}</Banner>}
      overlay={
        sending && (
          <Asking
            words={words}
            busy={sending === 'busy'}
            error={sending === 'unreachable' ? t('admin.inbox.replyReport.unreachable') : undefined}
          />
        )
      }
    />
  );
}

export interface FlagSceneProps {
  flag: FlagDetail;
  draft?: DecisionDraft;
  /** The product's panel. */
  panel?: ReactNode;
  /** Ask before the drafted decision is recorded. */
  asking?: boolean;
}

/** A flag's page; with `asking`, the question before its decision. */
export function FlagScene({
  flag,
  draft = { decision: null, note: '' },
  panel,
  asking,
}: FlagSceneProps) {
  const confirms = useQueueConfirms();
  return (
    <FlagView
      flag={flag}
      draft={draft}
      panel={panel}
      onDraft={noop}
      onDecide={noop}
      onBack={noop}
      overlay={asking && draft.decision && <Asking words={confirms.decide(flag, draft.decision)} />}
    />
  );
}

export interface DraftSceneProps {
  draft: DraftDetail;
  /** The person's edits, by field key. */
  edits?: Readonly<Record<string, string>>;
  asking?: 'approve' | 'reject';
}

/** A draft's page; with `asking`, the question before it runs or is rejected. */
export function DraftScene({ draft, edits = {}, asking }: DraftSceneProps) {
  const confirms = useQueueConfirms();
  const words =
    asking === 'approve'
      ? confirms.approve(draft, edits)
      : asking === 'reject'
        ? confirms.reject(draft)
        : null;
  return (
    <DraftView
      draft={draft}
      values={edits}
      onValue={noop}
      onApprove={noop}
      onReject={noop}
      onBack={noop}
      overlay={words && <Asking words={words} />}
    />
  );
}
