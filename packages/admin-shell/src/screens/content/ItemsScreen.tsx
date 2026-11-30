// Content › Items: every item in every language. The address keeps the filters (`?kind=`,
// `?locale=`, `?q=`), the open item (`?item=`) and what it shows (`?view=edit`, or `?view=compare`
// with `&start=` and `&end=`), so a link opens the same page and Back keeps the filters.
import { listContentItems } from '@buffcore/contracts/content';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { params } from '../people/navigate.ts';
import { ContentItemsView } from './ContentItemsView.tsx';
import { type ItemPlace, ItemScreen } from './ItemScreen.tsx';
import { useKinds } from './navigate.ts';

type Filters = { kind: string; locale: string; q: string };

function ItemsList({
  filters,
  onFilters,
  onOpen,
}: {
  filters: Filters;
  onFilters: (next: Filters) => void;
  onOpen: (itemId: string) => void;
}) {
  const { api, product } = useAdmin();
  const kinds = useKinds();
  const items = usePagedRoute(api, listContentItems, { limit: 25, ...params(filters) });
  return (
    <ContentItemsView
      items={items.items}
      kinds={kinds}
      locales={product.locales}
      kind={filters.kind}
      locale={filters.locale}
      query={filters.q}
      onKind={(kind) => onFilters({ ...filters, kind })}
      onLocale={(locale) => onFilters({ ...filters, locale })}
      onSearch={(q) => onFilters({ ...filters, q })}
      onOpen={onOpen}
      hasMore={items.hasMore}
      loadingMore={items.loadingMore}
      onMore={items.more}
      state={
        items.isPending ? (
          <Loading />
        ) : items.error ? (
          <ErrorState error={items.error} onRetry={items.refetch} />
        ) : undefined
      }
    />
  );
}

const VIEWS: readonly string[] = ['edit', 'compare'];

export function ItemsScreen() {
  const [search, setSearch] = useSearchParams();
  const filters: Filters = {
    kind: search.kind ?? '',
    locale: search.locale ?? '',
    q: search.q ?? '',
  };
  const item = search.item;
  if (item) {
    const place: ItemPlace = {
      ...(search.view && VIEWS.includes(search.view)
        ? { view: search.view as NonNullable<ItemPlace['view']> }
        : {}),
      ...(search.start ? { start: search.start } : {}),
      ...(search.end ? { end: search.end } : {}),
    };
    return (
      <ItemScreen
        key={item}
        itemId={item}
        place={place}
        onPlace={(next) => setSearch(params({ ...filters, item, ...next }))}
        onOpenItem={(id) => setSearch(params({ ...filters, item: id }))}
        onBack={() => setSearch(params(filters))}
      />
    );
  }
  return (
    <ItemsList
      filters={filters}
      onFilters={(next) => setSearch(params(next))}
      onOpen={(id) => setSearch(params({ ...filters, item: id }))}
    />
  );
}
