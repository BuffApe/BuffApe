// Closing a report without a reply (P1's approval): a note saying why, asked first; once closed,
// who closed it, when, and their note. Part of the report's page.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Panel } from '../../components/Panel.tsx';
import { TextArea } from '../../components/TextArea.tsx';
import { NOTE_MAX } from './FlagDecision.tsx';
import { caption } from './queue-parts.tsx';

export interface ReportCloseProps {
  note: string;
  onNote: (note: string) => void;
  /** Ask before closing it (a note is needed). */
  onClose: () => void;
}

export function ReportClosePanel({ note, onNote, onClose }: ReportCloseProps) {
  const t = useT();
  const ready = note.trim().length > 0;
  return (
    <Panel title={t('admin.inbox.report.closeTitle')}>
      <span style={caption}>{t('admin.inbox.report.closeHelp')}</span>
      <TextArea
        label={t('admin.inbox.flag.note')}
        value={note}
        maxLength={NOTE_MAX}
        onChange={onNote}
        help={t('admin.inbox.report.closeNoteHelp')}
      />
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}
      >
        <Button variant="secondary" icon="circle-check" disabled={!ready} onClick={onClose}>
          {t('admin.inbox.report.close')}
        </Button>
        {!ready && <span style={caption}>{t('admin.inbox.report.closeNeeds')}</span>}
      </div>
    </Panel>
  );
}
