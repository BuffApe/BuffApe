import type { RouteDef, RouteInput, RouteOutput } from '@buffcore/contracts';
import { formatDateTime, formatList, formatNumber, formatRelativeTime } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { Client } from '@buffcore/sdk';
import { useInfiniteQuery } from '@tanstack/react-query';

const AGES = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1_000],
] as const;

/** Dates, numbers and money through `Intl`, in the operator's language and time zone. */
export function useFormat() {
  const { locale } = useLocale();
  const t = useT();
  const usd = (dollars: number) =>
    formatNumber(locale, dollars, { style: 'currency', currency: 'USD' });
  return {
    dateTime: (iso: string) => formatDateTime(locale, iso),
    /** How long before `from` `at` was, both ISO times: "4 seconds ago", "yesterday". */
    ago: (at: string, from: string) => {
      const ms = Math.max(0, Date.parse(from) - Date.parse(at));
      const [unit, size] = AGES.find(([, size]) => ms >= size) ?? AGES[3];
      return formatRelativeTime(locale, -Math.floor(ms / size), unit);
    },
    number: (n: number) => formatNumber(locale, n),
    /** AI costs are stored in millionths of a US dollar. */
    microUsd: (micro: number) =>
      formatNumber(locale, micro / 1_000_000, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 6,
      }),
    /**
     * Spend in whole cents, for totals and columns read at a glance. An amount that rounds to
     * nothing but isn't nothing reads "<$0.01" (the exact amount is on the call or the run).
     */
    spend: (micro: number) =>
      micro > 0 && micro < 5_000
        ? t('admin.common.lessThan', { amount: usd(0.01) })
        : usd(micro / 1_000_000),
    ms: (n: number) =>
      formatNumber(locale, n, { style: 'unit', unit: 'millisecond', unitDisplay: 'short' }),
    list: (items: readonly string[]) => formatList(locale, items),
    /** A share (0.42) as a whole percentage ("42%"). */
    percent: (share: number) =>
      formatNumber(locale, share, { style: 'percent', maximumFractionDigits: 0 }),
    language: (tag: string) => {
      try {
        return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag;
      } catch {
        return tag;
      }
    },
  };
}

/** A role's name: `admin.roles.<role>` from the catalogs, or the role's key when none is given. */
export function useRoleLabel() {
  const t = useT();
  return (role: string) => {
    const key = `admin.roles.${role}`;
    const label = t(key);
    return label === key ? role : label;
  };
}

type Paged = { items: unknown[]; nextCursor: string | null };
type Item<R extends RouteDef> = RouteOutput<R> extends { items: (infer I)[] } ? I : never;

/**
 * A list route read page by page (`?cursor=…`): the rows so far, and `more()` for the next page.
 * Keyed like `useRoute` (with the client's language), so `useAction(…, [path])` refreshes it.
 */
export function usePagedRoute<R extends RouteDef>(
  api: Client,
  route: R,
  query: Record<string, unknown> = {},
  /** The path's parameters, e.g. `{ accountId }`. */
  params?: Record<string, unknown>,
) {
  const result = useInfiniteQuery({
    queryKey: [route.method, route.path, { params, query }, api.locale(), 'pages'],
    queryFn: ({ pageParam }) =>
      api.call(route, {
        ...(params ? { params } : {}),
        query: { ...query, ...(pageParam ? { cursor: pageParam } : {}) },
      } as RouteInput<R>) as Promise<Paged>,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return {
    items: (result.data?.pages.flatMap((p) => p.items) ?? []) as Item<R>[],
    isPending: result.isPending,
    error: result.error,
    refetch: () => void result.refetch(),
    hasMore: result.hasNextPage,
    loadingMore: result.isFetchingNextPage,
    more: () => void result.fetchNextPage(),
  };
}
