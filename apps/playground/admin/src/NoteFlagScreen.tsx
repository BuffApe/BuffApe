// The playground's panel in a flag's page (`createAdmin({ inboxKinds: { flag: { Panel } } })`):
// for a note with the test phrase, the note itself, read by the flag's ref (an audited read); for
// a flag a report raised ("Something felt wrong"), what was reported.
import { ErrorState, type InboxPanelProps, Loading, Panel, useAdmin } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { getNoteForOperator, SAFETY_TEST_PHRASE } from '../../src/modules/notes/contract.ts';
import { NoteFlagPanel } from './NoteFlagPanel.tsx';

/** The note a flag points at (`note:<id>`), or none. */
const noteOf = (ref: string) => (ref.startsWith('note:') ? ref.slice('note:'.length) : null);

export function NoteFlagScreen({ item }: InboxPanelProps) {
  const noteId = noteOf(item.ref);
  // A flag a report raised: the opened item carries the report (the slot's type doesn't say so).
  const report = (item as { report?: { text: string } }).report;
  if (noteId) return <FlaggedNote noteId={noteId} />;
  return report ? <ReportedText text={report.text} /> : null;
}

function FlaggedNote({ noteId }: { noteId: string }) {
  const t = useT();
  const { api } = useAdmin();
  const note = useRoute(api, getNoteForOperator, { params: { noteId } });
  if (note.isPending) return <Loading label={t('playground.flag.loading')} />;
  if (note.error) {
    const gone = note.error instanceof ApiCallError && note.error.status === 404;
    return gone ? (
      <Panel title={t('playground.flag.note')}>
        <p style={{ margin: 0 }}>{t('playground.flag.gone')}</p>
      </Panel>
    ) : (
      <ErrorState error={note.error} onRetry={note.refetch} />
    );
  }
  return (
    <NoteFlagPanel
      text={note.data.body}
      phrase={SAFETY_TEST_PHRASE}
      writtenAt={note.data.createdAt}
    />
  );
}

function ReportedText({ text }: { text: string }) {
  const t = useT();
  return (
    <Panel title={t('admin.inbox.report.text')}>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</p>
    </Panel>
  );
}
