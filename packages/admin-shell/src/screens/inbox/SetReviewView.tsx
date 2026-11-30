// Set review: a content set's versions beside what is live, and the choices: remove an item,
// send the set back with a note, approve and publish, or (once live) roll back. A generated set
// also shows its QA report: the summary on top, each item's result on its panel, and one item can
// be sent back to regenerate.
// A view: props in, UI out.
import type { ContentSetDetail } from '@buffcore/contracts/content';
import type { InboxRow } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { ContentKindView } from '../../admin-context.ts';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { EmptyState } from '../../components/states.tsx';
import { useFormat } from '../../hooks.ts';
import { AssignControl } from './AssignControl.tsx';
import { BackButton } from './BackButton.tsx';
import type { Names } from './labels.ts';
import { QAReport, type QAReportSummary } from './QAReport.tsx';
import { SetFacts } from './SetFacts.tsx';
import type { ReviewVersion, SetVersion } from './types.ts';
import { VersionPanel } from './VersionPanel.tsx';

export interface SetReviewViewProps {
  /** The review item in the inbox: who has it. */
  item: InboxRow;
  set: ContentSetDetail;
  /** The set's versions with their content, in the set's order. */
  versions: readonly ReviewVersion[];
  /** How the product shows each content kind (`useAdmin().contentKinds`). */
  kinds: Readonly<Record<string, ContentKindView>>;
  meId: string;
  names: Names;
  onBack: () => void;
  onAssign: (assigneeId: string | null) => void;
  onRemove: (version: SetVersion) => void;
  /** Opens the note sheet. */
  onSendBack: () => void;
  onPublish: () => void;
  onRollBack: () => void;
  /** A generated set's QA report: the run and its cost (the `generation` feature). */
  report?: QAReportSummary | undefined;
  onOpenRun?: ((runId: string) => void) | undefined;
  /** Opens the note sheet for one generated item, which regenerates with the note. */
  onSendBackItem?: ((version: SetVersion) => void) | undefined;
  /** Where the embedded app preview goes, beside the page. Nothing is shown while it's empty. */
  preview?: ReactNode;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

const noop = () => {};

export function SetReviewView({
  item,
  set,
  versions,
  kinds,
  meId,
  names,
  onBack,
  onAssign,
  onRemove,
  onSendBack,
  onPublish,
  onRollBack,
  report,
  onOpenRun,
  onSendBackItem,
  preview,
  notice,
  overlay,
}: SetReviewViewProps) {
  const t = useT();
  const f = useFormat();
  const reviewing = set.state === 'in_review';
  const count = set.versions.length;
  // An approval is of what the reviewer has seen: every version must have loaded.
  const seen = versions.every((v) => !v.state);
  // Items sent back are regenerating: the set is approved once they are back.
  const waiting = versions.some((v) => v.qa?.result === 'working');
  const flagged = versions.filter((v) => v.qa?.result === 'flagged').length;
  // A set rolls back only while all its versions are still the live ones.
  const stillLive = set.versions.every((v) => v.liveVersionId === v.id);
  return (
    <Page
      audit={false}
      title={set.title}
      sub={t('admin.inbox.set.sub')}
      margin={preview}
      actions={
        <>
          <BackButton onBack={onBack} />
          <AssignControl item={item} meId={meId} names={names} onAssign={onAssign} />
        </>
      }
      actionBar={
        reviewing ? (
          <ActionBar
            secondary={
              <Button variant="secondary" icon="undo-2" onClick={onSendBack}>
                {t('admin.inbox.sendBack.action')}
              </Button>
            }
            status={
              flagged > 0
                ? t('admin.generation.qa.goLiveFlagged', { count, flagged })
                : t('admin.inbox.set.goLive', { count })
            }
            primary={
              <Button icon="check" disabled={count === 0 || !seen || waiting} onClick={onPublish}>
                {t('admin.inbox.publish.action')}
              </Button>
            }
          />
        ) : set.state === 'published' && stillLive ? (
          <ActionBar
            status={
              set.publishedAt &&
              t('admin.inbox.set.liveSince', { date: f.dateTime(set.publishedAt) })
            }
            primary={
              <Button variant="danger" icon="rotate-ccw" onClick={onRollBack}>
                {t('admin.inbox.rollBack.action')}
              </Button>
            }
          />
        ) : undefined
      }
    >
      {notice}
      {set.state === 'drafting' && (
        <Banner tone="info" title={t('admin.inbox.set.banner.drafting')}>
          {t('admin.inbox.set.banner.draftingBody')}
        </Banner>
      )}
      {set.state === 'published' && (
        <Banner tone={stillLive ? 'success' : 'info'} title={t('admin.inbox.set.banner.published')}>
          {stillLive
            ? t('admin.inbox.set.banner.publishedBody')
            : t('admin.inbox.set.banner.publishedSuperseded')}
        </Banner>
      )}
      {set.state === 'rolled_back' && (
        <Banner tone="attention" title={t('admin.inbox.set.banner.rolledBack')}>
          {t('admin.inbox.set.banner.rolledBackBody')}
        </Banner>
      )}
      {report && <QAReport report={report} versions={versions} onOpenRun={onOpenRun ?? noop} />}
      <SetFacts set={set} kinds={kinds} names={names} />
      {versions.length === 0 ? (
        <EmptyState icon="layers" title={t('admin.inbox.set.empty')}>
          {t('admin.inbox.set.emptyBody')}
        </EmptyState>
      ) : (
        versions.map((v) => (
          <VersionPanel
            key={v.row.id}
            version={v}
            kinds={kinds}
            onRemove={reviewing ? () => onRemove(v.row) : undefined}
            onSendBack={
              reviewing && onSendBackItem && v.qa && v.qa.result !== 'working'
                ? () => onSendBackItem(v.row)
                : undefined
            }
          />
        ))
      )}
      {overlay}
    </Page>
  );
}
