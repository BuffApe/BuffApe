// Writing a reply to a report by hand (S18b), where no draft waits: who gets it, the language to
// write it in, and Send, asked first. Part of the report's Reply panel.
import { REPLY_TEXT_MAX } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { TextArea } from '../../components/TextArea.tsx';
import { useFormat } from '../../hooks.ts';
import { caption } from './queue-parts.tsx';
import type { ReportDetail } from './queue-types.ts';

export interface ReportWriteProps {
  text: string;
  onText: (text: string) => void;
  /** Ask before sending it (some text is needed). */
  onSend: () => void;
}

export function ReportWrite({
  report,
  text,
  onText,
  onSend,
}: ReportWriteProps & { report: ReportDetail }) {
  const t = useT();
  const f = useFormat();
  const ready = text.trim().length > 0;
  const words = { name: report.from, language: f.language(report.locale) };
  return (
    <>
      <TextArea
        label={t('admin.inbox.report.write.label')}
        rows={8}
        value={text}
        maxLength={REPLY_TEXT_MAX}
        onChange={onText}
        help={t(
          report.byProfile
            ? 'admin.inbox.report.write.toMembers'
            : 'admin.inbox.report.write.toMember',
          words,
        )}
      />
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}
      >
        <Button icon="mail" disabled={!ready} onClick={onSend}>
          {t('admin.inbox.report.write.send')}
        </Button>
        {!ready && <span style={caption}>{t('admin.inbox.report.write.needs')}</span>}
      </div>
    </>
  );
}
