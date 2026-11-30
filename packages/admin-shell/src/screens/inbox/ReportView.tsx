// One report (an audited read): who sent it and when, what they wrote, and where the reply stands.
// A drafted reply waits in AI drafts, where the Owner edits and sends it; where none waits, the page
// says why and the Owner writes the reply here. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { BackButton } from './BackButton.tsx';
import { caption, Quote } from './queue-parts.tsx';
import type { ReportDetail } from './queue-types.ts';
import { ReportClosePanel, type ReportCloseProps } from './ReportClose.tsx';
import { ReportWrite, type ReportWriteProps } from './ReportWrite.tsx';
import { ReplyBadge } from './SupportView.tsx';

export interface ReportViewProps {
  report: ReportDetail;
  onBack: () => void;
  /** Open the drafted reply in AI drafts. */
  onOpenDraft: (draftId: string) => void;
  /** Writing the reply by hand (while it is open and no draft waits). */
  write?: ReportWriteProps;
  /** Closing it without a reply, with a note (while it is open). */
  close?: ReportCloseProps;
  actions?: ReactNode;
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** Where the reply stands, in a sentence. */
function useReplyText() {
  const t = useT();
  const f = useFormat();
  return ({ reply, locale }: ReportDetail) => {
    if (reply.state === 'sent')
      return t('admin.inbox.report.replySent', { name: reply.by, date: f.dateTime(reply.at) });
    if (reply.state === 'closed')
      return t('admin.inbox.report.closedBy', { name: reply.by, date: f.dateTime(reply.at) });
    if (reply.state === 'none') return t(`admin.inbox.report.noDraft.${reply.why}`);
    return t(`admin.inbox.report.reply.${reply.state}`, { language: f.language(locale) });
  };
}

export function ReportView(props: ReportViewProps) {
  const { report, onBack, onOpenDraft, write, close, actions, notice, overlay } = props;
  const t = useT();
  const f = useFormat();
  const replyText = useReplyText();
  const reply = report.reply;
  return (
    <Page
      audit
      title={t('admin.inbox.report.title', { category: report.category })}
      actions={
        <>
          <BackButton onBack={onBack} />
          {actions}
        </>
      }
    >
      {notice}
      <Panel>
        <KV
          cols={2}
          items={[
            [
              t('admin.inbox.field.displayId'),
              <span key="id" style={monoText}>
                {report.displayId}
              </span>,
            ],
            [t('admin.inbox.cols.from'), report.from],
            [t('admin.inbox.cols.category'), report.category],
            [t('admin.inbox.field.language'), f.language(report.locale)],
            [t('admin.inbox.cols.received'), f.dateTime(report.receivedAt)],
            [t('admin.inbox.field.about'), report.about ?? t('admin.inbox.report.aboutNothing')],
          ]}
        />
      </Panel>
      <Panel title={t('admin.inbox.report.text')}>
        <p style={{ ...bodyText, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {report.text}
        </p>
      </Panel>
      <Panel title={t('admin.inbox.report.replyTitle')} action={<ReplyBadge reply={reply} />}>
        <span style={caption}>{replyText(report)}</span>
        {reply.state === 'closed' && reply.note && <Quote>{reply.note}</Quote>}
        {reply.state === 'drafted' && (
          <div>
            <Button icon="pencil" onClick={() => onOpenDraft(reply.draftId)}>
              {t('admin.inbox.report.openDraft', { id: reply.displayId })}
            </Button>
          </div>
        )}
        {write && reply.state === 'none' && report.status === 'open' && (
          <ReportWrite report={report} {...write} />
        )}
      </Panel>
      {close && report.status === 'open' && <ReportClosePanel {...close} />}
      {overlay}
    </Page>
  );
}
