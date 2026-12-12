import type { RouteDef, RouteInput, RouteOutput } from '@buffcore/contracts';
import { type UseQueryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Client } from './client.ts';

/** The cache key `useRoute` reads a route under, so a write's reply can update the read. */
export const routeKey = <R extends RouteDef>(client: Client, route: R, input: RouteInput<R>) => [
  route.method,
  route.path,
  input,
  client.locale(),
  ...(client.accountId === undefined ? [] : [client.accountId]),
];

/**
 * Read a route: cached and refetched by TanStack Query, keyed by path, input and the client's
 * language and acting account, so switching accounts or languages reads the right cache entry.
 */
export function useRoute<R extends RouteDef>(
  client: Client,
  route: R,
  input: RouteInput<R>,
  options: Omit<UseQueryOptions<RouteOutput<R>>, 'queryKey' | 'queryFn'> = {},
) {
  return useQuery({
    queryKey: routeKey(client, route, input),
    queryFn: () => client.call(route, input),
    ...options,
  });
}

/** Run a write; on success, refresh reads under the given paths (or everything). */
export function useAction<R extends RouteDef>(
  client: Client,
  route: R,
  invalidate?: readonly string[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouteInput<R>) => client.call(route, input),
    onSuccess: () =>
      invalidate
        ? Promise.all(
            invalidate.map((path) => queryClient.invalidateQueries({ queryKey: ['GET', path] })),
          )
        : queryClient.invalidateQueries(),
  });
}

export {
  QueryClient,
  QueryClientProvider,
  useQueries,
  useQueryClient,
} from '@tanstack/react-query';
