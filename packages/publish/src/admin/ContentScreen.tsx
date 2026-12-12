// The "Pages" screen: the list, a record in the editor (`?record=<id>`), a new one (`?new=<kind>`),
// or a record's history (`&view=history`), kept in the search parameters so links can be shared.
import {
  ErrorState,
  Loading,
  useAdmin,
  usePagedRoute,
  useSearchParams,
} from '@buffcore/admin-shell';
import { routeKey, useQueryClient, useRoute } from '@buffcore/sdk/react';
import { useRef, useState } from 'react';
import * as c from '../access/contract.ts';
import { StarterNotice } from '../studio/StarterNotice.tsx';
import { EditorScreen } from './editor/EditorScreen.tsx';
import { ListView } from './editor/ListView.tsx';
import { type EditorSetup, useEditorSetup } from './editor/setup.ts';
import * as h from './history/contract.ts';
import { HistoryScreen } from './history/HistoryScreen.tsx';
import { isId } from './ids.ts';
import { MediaThumb } from './media/MediaThumb.tsx';
import { Thumb } from './parts.tsx';

/**
 * A record in the editor. A new one is created by the editor's first save; the address then
 * becomes the record's own (`?record=<id>`, in place of `?new=`) and the same editor goes on with
 * it, so nothing typed meanwhile is lost. Each save's reply updates the record's read, so Back,
 * History and the list reopen the latest draft. Reload reads it again and opens a fresh editor.
 */
export function Editing({
  itemId,
  kind,
  setup,
  go,
}: {
  itemId: string | null;
  kind: string;
  setup: EditorSetup;
  go: (s: Record<string, string>, options?: { replace?: boolean }) => void;
}) {
  const { api } = useAdmin();
  const queries = useQueryClient();
  const [opened, setOpened] = useState(0);
  // The record this editor created, for as long as the editor is open.
  const made = useRef<string | null>(null);
  const mine = itemId !== null && itemId === made.current;
  const record = useRoute(
    api,
    c.getRecord,
    { params: { itemId: itemId ?? '' } },
    {
      enabled: Boolean(itemId),
    },
  );
  if (itemId && !mine) {
    if (record.isPending) return <Loading />;
    if (record.error)
      return <ErrorState error={record.error} onRetry={() => void record.refetch()} />;
  }
  const data = itemId ? (record.data ?? null) : null;
  return (
    <EditorScreen
      key={`${itemId && !mine ? itemId : 'new'}:${opened}`}
      setup={setup}
      record={data}
      kind={data?.kind ?? kind}
      onSaved={(saved) => {
        queries.setQueryData(
          routeKey(api, c.getRecord, { params: { itemId: saved.itemId } }),
          saved,
        );
        void queries.invalidateQueries({ queryKey: ['GET', c.listRecords.path] });
        void queries.invalidateQueries({ queryKey: ['GET', h.listVersions.path] });
      }}
      onCreated={(id) => {
        made.current = id;
        go({ record: id }, { replace: true });
      }}
      onHistory={() => itemId && go({ record: itemId, view: 'history' })}
      onReload={() => void record.refetch().then(() => setOpened((n) => n + 1))}
    />
  );
}

function Pages() {
  const { api } = useAdmin();
  const [params, setSearch] = useSearchParams();
  // A record named in the address is opened only when it is an ID.
  const search: Record<string, string | undefined> = {
    ...params,
    record: isId(params.record) ? params.record : undefined,
  };
  const setup = useEditorSetup();
  const kinds = setup.kinds.map((k) => k.kind);
  const filters = { search: search.q ?? '', status: search.status ?? '', kind: search.kind ?? '' };
  const records = usePagedRoute(api, c.listRecords, {
    limit: 50,
    ...(filters.kind ? { kind: filters.kind } : {}),
  });
  if (setup.setup.isPending) return <Loading />;
  if (setup.setup.error)
    return <ErrorState error={setup.setup.error} onRetry={() => void setup.setup.refetch()} />;
  if (search.record && search.view === 'history')
    return (
      <HistoryScreen
        itemId={search.record}
        label={setup.label}
        onBack={() => setSearch({ record: search.record as string })}
      />
    );
  if (search.record || search.new !== undefined)
    return (
      <Editing
        itemId={search.record ?? null}
        kind={search.new || filters.kind || kinds[0] || ''}
        setup={setup}
        go={setSearch}
      />
    );
  const keep = (f: typeof filters) =>
    Object.fromEntries(
      Object.entries({ q: f.search, status: f.status, kind: f.kind }).filter(([, v]) => v),
    );
  return (
    <ListView
      records={records.items}
      kinds={kinds}
      filters={filters}
      onFilters={(f) => setSearch(keep(f))}
      onOpen={(itemId) => setSearch({ record: itemId })}
      onNew={() => setSearch({ new: filters.kind || kinds[0] || '' })}
      notice={<StarterNotice onOpen={() => setSearch({ status: 'draft' })} />}
      state={
        records.isPending ? (
          <Loading />
        ) : records.error ? (
          <ErrorState error={records.error} onRetry={records.refetch} />
        ) : undefined
      }
    />
  );
}

export function ContentScreen() {
  return (
    <Thumb.Provider value={MediaThumb}>
      <Pages />
    </Thumb.Provider>
  );
}
