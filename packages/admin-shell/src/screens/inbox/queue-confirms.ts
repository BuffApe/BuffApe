// What deciding a flag and finishing an AI draft ask before they are sent: exactly what changes and
// how to undo it; replying to a report and closing one without a reply too. The screens add the
// writes; the prototype's scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import { useFormat } from '../../hooks.ts';
import type { ConfirmWords } from '../content/confirms.ts';
import { useCallerText } from './DraftsView.tsx';
import { editedFields } from './DraftView.tsx';
import type { DraftDetail, FlagDecision, FlagDetail, ReportDetail } from './queue-types.ts';

export function useQueueConfirms() {
  const t = useT();
  const f = useFormat();
  const caller = useCallerText();

  return {
    decide: (flag: FlagDetail, decision: FlagDecision): ConfirmWords => {
      const how = t(`admin.inbox.decision.${decision}`);
      return {
        title: t('admin.inbox.decide.title', { id: flag.displayId, how }),
        changes: [
          t('admin.inbox.decide.closes', { how }),
          t('admin.inbox.decide.note'),
          t('admin.inbox.decide.product'),
        ],
        undo: t('admin.inbox.decide.undo'),
        ok: t('admin.inbox.decide.ok', { how }),
        done: t('admin.inbox.decide.done', { id: flag.displayId, how }),
      };
    },

    /** Run the action: as drafted, or with the person's edits when they made some. */
    approve: (draft: DraftDetail, values: Readonly<Record<string, string>>): ConfirmWords => {
      const edited = editedFields(draft, values);
      return {
        title: t(edited.length ? 'admin.inbox.approve.titleEdited' : 'admin.inbox.approve.title', {
          action: draft.action,
        }),
        changes: [
          ...(edited.length
            ? [t('admin.inbox.approve.edited', { fields: f.list(edited.map((x) => x.label)) })]
            : []),
          ...draft.effects,
          t('admin.inbox.approve.asAsked'),
        ],
        undo: draft.undo ?? t('admin.inbox.approve.noUndo'),
        ok: t(edited.length ? 'admin.inbox.draft.send' : 'admin.inbox.draft.approve'),
        done: t('admin.inbox.approve.done', { action: draft.action }),
      };
    },

    /** Close a report without a reply (P1's approval): the reporter hears nothing. */
    closeReport: (report: ReportDetail): ConfirmWords => ({
      title: t('admin.inbox.closeReport.title', { id: report.displayId }),
      changes: [
        t('admin.inbox.closeReport.closes'),
        t('admin.inbox.closeReport.silent'),
        t('admin.inbox.closeReport.note'),
      ],
      undo: t('admin.inbox.closeReport.undo'),
      ok: t('admin.inbox.report.close'),
      done: t('admin.inbox.closeReport.done', { id: report.displayId }),
    }),

    /** Send a reply written by hand (S18b): it is emailed, and the report closes as replied. */
    replyReport: (report: ReportDetail): ConfirmWords => ({
      title: t('admin.inbox.replyReport.title', { id: report.displayId }),
      changes: [
        t(
          report.byProfile
            ? 'admin.inbox.replyReport.toMembers'
            : 'admin.inbox.replyReport.toMember',
          { name: report.from, language: f.language(report.locale) },
        ),
        t('admin.inbox.replyReport.closes'),
      ],
      undo: t('admin.inbox.replyReport.undo'),
      ok: t('admin.inbox.report.write.send'),
      done: t('admin.inbox.replyReport.done', { id: report.displayId }),
    }),

    reject: (draft: DraftDetail): ConfirmWords => ({
      title: t('admin.inbox.reject.title', { action: draft.action }),
      changes: [
        t('admin.inbox.reject.nothing'),
        t('admin.inbox.reject.told', { caller: caller(draft.caller) }),
      ],
      undo: t('admin.inbox.reject.undo'),
      ok: t('admin.inbox.draft.reject'),
      done: t('admin.inbox.reject.done', { action: draft.action }),
    }),
  };
}
