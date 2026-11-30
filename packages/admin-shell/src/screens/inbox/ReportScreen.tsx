// One report, read from the inbox (an audited read): who sent it, what they wrote, where its reply
// stands (a waiting draft opens in AI drafts; with none, why), replying by hand, and closing it
// without a reply, with a note, each asked first.
import { AI_DRAFT } from '@buffcore/contracts/automation';
import { listInbox } from '@buffcore/contracts/inbox';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useOpen } from '../people/navigate.ts';
import { AssignControl } from './AssignControl.tsx';
import { ItemLoader, type OpenedItem } from './queue-item.tsx';
import { useAccountNames, useLookup, useProfileNames } from './queue-lookup.ts';
import { reportDetail } from './queue-map.ts';
import { ReportView } from './ReportView.tsx';
import { useAssign } from './useAssign.ts';
import { useNames } from './useNames.ts';
import { useReplyError, useReportWrites } from './useReportWrites.ts';

export const DRAFTS_PATH = '/automation/approvals';

/**
 * The waiting AI drafts about a report (with `automation` on), found by what each is about: the
 * report's item (`item:<id>`) or the report (`report:<id>`).
 */
export function useReplyDrafts() {
  const { api, product } = useAdmin();
  const drafts = useRoute(
    api,
    listInbox,
    { query: { kind: AI_DRAFT, status: 'open', limit: 100 } },
    { enabled: product.features.includes('automation') },
  );
  const items = drafts.data?.items ?? [];
  return (itemId: string, reportId: string) =>
    items.find((d) => d.ref === `item:${itemId}` || d.ref === `report:${reportId}`);
}

export function ReportPage({
  item,
  onBack,
}: {
  item: OpenedItem & { report: NonNullable<OpenedItem['report']> };
  onBack: () => void;
}) {
  const { me } = useAdmin();
  const account = useAccountNames(item.accountId);
  const lookup = useLookup({
    profiles: useProfileNames([item.accountId]),
    account: { id: item.accountId, ...account },
  });
  const names = useNames();
  const waiting = useReplyDrafts();
  const go = useOpen();
  const confirm = useConfirm(useReplyError());
  const assign = useAssign(confirm, names);
  const ref = item.report.ref?.split(':')[0];
  const report = reportDetail(
    item,
    waiting(item.id, item.report.id),
    lookup,
    ref ? lookup.word('refs', ref) : null,
  );
  const { write, close } = useReportWrites(report, confirm.ask);
  return (
    <ReportView
      report={report}
      onBack={onBack}
      onOpenDraft={(draftId) => go(DRAFTS_PATH, { item: draftId })}
      write={write}
      close={close}
      actions={
        <AssignControl
          item={item}
          meId={me.user.id}
          names={names}
          onAssign={(id) => assign(item, id)}
        />
      }
      notice={confirm.notice}
      overlay={confirm.dialog}
    />
  );
}

export function ReportLoader({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  return (
    <ItemLoader itemId={itemId} onBack={onBack}>
      {(item) =>
        item.report ? <ReportPage item={{ ...item, report: item.report }} onBack={onBack} /> : null
      }
    </ItemLoader>
  );
}
