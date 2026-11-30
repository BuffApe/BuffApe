// Content › Sets: the list by state and kind, and "New set" (asked before it is sent). The address
// keeps the state (`?state=`), the kind (`?kind=`) and the open set (`?set=`), so a link opens the
// same view and Back keeps the filters.
import { CONTENT_SET_STATES, createContentSet, listContentSets } from '@buffcore/contracts/content';
import { useAction } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { params } from '../people/navigate.ts';
import { ContentSetsView, type SetFilter } from './ContentSetsView.tsx';
import { useContentConfirms } from './confirms.ts';
import { NewSetSheet } from './NewSetSheet.tsx';
import { useKinds } from './navigate.ts';
import { SetScreen } from './SetScreen.tsx';

type Filters = { state: SetFilter; kind: string };

function SetsList({
  filters,
  onFilters,
  onOpen,
}: {
  filters: Filters;
  onFilters: (next: Filters) => void;
  onOpen: (setId: string) => void;
}) {
  const { api, product } = useAdmin();
  const kinds = useKinds();
  const words = useContentConfirms(kinds);
  const confirm = useConfirm(useDescribeError());
  const { state, kind } = filters;
  const sets = usePagedRoute(api, listContentSets, {
    limit: 25,
    ...(state !== 'all' ? { state } : {}),
    ...(kind ? { kind } : {}),
  });
  const create = useAction(api, createContentSet, [listContentSets.path]);
  const [adding, setAdding] = useState(false);
  return (
    <ContentSetsView
      sets={sets.items}
      kinds={kinds}
      show={state}
      onShow={(next) => onFilters({ state: next, kind })}
      kind={kind}
      onKind={(next) => onFilters({ state, kind: next })}
      onOpen={onOpen}
      onNew={() => setAdding(true)}
      hasMore={sets.hasMore}
      loadingMore={sets.loadingMore}
      onMore={sets.more}
      state={
        sets.isPending ? (
          <Loading />
        ) : sets.error ? (
          <ErrorState error={sets.error} onRetry={sets.refetch} />
        ) : undefined
      }
      notice={confirm.notice}
      overlay={
        <>
          {adding && (
            <NewSetSheet
              kinds={kinds}
              locales={product.locales}
              onCancel={() => setAdding(false)}
              onSubmit={(set) => {
                setAdding(false);
                confirm.ask({ ...words.newSet(set), run: () => create.mutateAsync({ body: set }) });
              }}
            />
          )}
          {confirm.dialog}
        </>
      }
    />
  );
}

/** Search parameters without the defaults (every state, every kind). */
const filtersOf = ({ state, kind }: Filters) =>
  params({ state: state === 'all' ? '' : state, kind });

export function SetsScreen() {
  const [search, setSearch] = useSearchParams();
  const state = CONTENT_SET_STATES.find((s) => s === search.state) ?? 'all';
  const filters: Filters = { state, kind: search.kind ?? '' };
  if (search.set)
    return (
      <SetScreen key={search.set} setId={search.set} onBack={() => setSearch(filtersOf(filters))} />
    );
  return (
    <SetsList
      filters={filters}
      onFilters={(next) => setSearch(filtersOf(next))}
      onOpen={(set) => setSearch({ ...filtersOf(filters), set })}
    />
  );
}
