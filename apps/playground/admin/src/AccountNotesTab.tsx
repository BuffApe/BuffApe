// The playground's tab on a People account: that account's notes. A product adds a tab like this
// with `createAdmin({ people: { accountTabs: [{ key, label, screen }] } })`; the screen gets the
// account's ID. Reading the notes is a named sensitive read, so the server audits it.
import { ErrorState, Loading, useAdmin, usePagedRoute } from '@buffcore/admin-shell';
import { listAllNotes } from '../../src/modules/notes/contract.ts';
import { NotesList } from './NotesScreen.tsx';

export function AccountNotesTab({ id }: { id: string }) {
  const { api } = useAdmin();
  const notes = usePagedRoute(api, listAllNotes, { accountId: id, limit: 50 });
  return (
    <NotesList
      notes={notes.items}
      showAccount={false}
      hasMore={notes.hasMore}
      loadingMore={notes.loadingMore}
      onMore={notes.more}
      state={
        notes.isPending ? (
          <Loading />
        ) : notes.error ? (
          <ErrorState error={notes.error} onRetry={notes.refetch} />
        ) : undefined
      }
    />
  );
}
