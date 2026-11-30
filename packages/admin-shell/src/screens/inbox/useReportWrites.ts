// The report page's two writes, each asked first: a reply written by hand (emailed, and the report
// closes as replied) and closing it without a reply, with a note. Both refresh what closing does.
import {
  closeReport,
  getInboxItem,
  listInbox,
  listReports,
  replyToReport,
} from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useAction } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import type { ConfirmSpec } from '../../components/ConfirmDialog.tsx';
import { useDescribeError } from '../../components/states.tsx';
import { useQueueConfirms } from './queue-confirms.ts';
import type { ReportDetail } from './queue-types.ts';
import type { ReportCloseProps } from './ReportClose.tsx';
import type { ReportWriteProps } from './ReportWrite.tsx';

/** A failed write in the reader's words; nobody left to email in the console's own. */
export function useReplyError() {
  const t = useT();
  const describe = useDescribeError();
  return (error: unknown) =>
    error instanceof ApiCallError && error.code === 'reporter_unreachable'
      ? t('admin.inbox.replyReport.unreachable')
      : describe(error);
}

export function useReportWrites(
  report: ReportDetail,
  ask: (spec: ConfirmSpec) => void,
): { write: ReportWriteProps; close: ReportCloseProps } {
  const { api } = useAdmin();
  const confirms = useQueueConfirms();
  const refresh = [getInboxItem.path, listReports.path, listInbox.path];
  const closing = useAction(api, closeReport, refresh);
  const replying = useAction(api, replyToReport, refresh);
  const [note, setNote] = useState('');
  const [text, setText] = useState('');
  const params = { itemId: report.id };
  const onSend = () => {
    const said = text.trim();
    if (!said) return;
    ask({
      ...confirms.replyReport(report),
      run: () => replying.mutateAsync({ params, body: { text: said } }),
    });
  };
  const onClose = () => {
    const why = note.trim();
    if (!why) return;
    ask({
      ...confirms.closeReport(report),
      run: () => closing.mutateAsync({ params, body: { note: why } }),
    });
  };
  return {
    write: { text, onText: setText, onSend },
    close: { note, onNote: setNote, onClose },
  };
}
