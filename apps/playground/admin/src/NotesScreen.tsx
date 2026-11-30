// Playground › Notes: every account's notes. Opening it is a named sensitive read, so the
// screen shows the audit line (the registry marks it `audit: true`).
import {
  Button,
  DataList,
  ErrorState,
  Loading,
  Page,
  useAdmin,
  useFormat,
  usePagedRoute,
} from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { listAllNotes, type Note } from '../../src/modules/notes/contract.ts';

export type AdminNote = Note & { accountId: string };

export interface NotesViewProps {
  notes: readonly AdminNote[];
  /** Show which account each note is in (off inside one account's tab). */
  showAccount?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

/** The notes list alone: used by the page below and inside one account's People tab. */
export function NotesList({
  notes,
  showAccount = true,
  hasMore,
  loadingMore,
  onMore,
  state,
}: NotesViewProps) {
  const t = useT();
  const f = useFormat();
  if (state) return <>{state}</>;
  return (
    <>
      <DataList
        label={t('playground.notes.listLabel')}
        cols={[
          { k: t('playground.notes.cols.written'), w: 'minmax(0,1.2fr)' },
          { k: t('playground.notes.cols.title'), w: 'minmax(0,1.5fr)' },
          { k: t('playground.notes.cols.note'), w: 'minmax(0,3fr)' },
          ...(showAccount ? [{ k: t('playground.notes.cols.account'), w: 'minmax(0,1.5fr)' }] : []),
        ]}
        rows={notes.map((n) => ({
          id: n.id,
          cells: [
            { v: f.dateTime(n.createdAt), sort: n.createdAt },
            { v: n.title },
            { v: n.body },
            ...(showAccount
              ? [
                  {
                    v: n.accountId,
                    el: (
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 'var(--font-size-caption)',
                        }}
                      >
                        {n.accountId}
                      </span>
                    ),
                  },
                ]
              : []),
          ],
        }))}
        empty={t('playground.notes.empty')}
      />
      {hasMore && onMore && (
        <div>
          <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}

/** The whole page, title and audit line included, so its prototype scene shows all of it. */
export function NotesView(props: NotesViewProps) {
  const t = useT();
  return (
    <Page title={t('playground.rail.notes')} audit>
      <NotesList {...props} />
    </Page>
  );
}

export function NotesScreen() {
  const { api } = useAdmin();
  const notes = usePagedRoute(api, listAllNotes, { limit: 50 });
  return (
    <NotesView
      notes={notes.items}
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
