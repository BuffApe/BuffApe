import { useNavigate, useRouterState } from '@tanstack/react-router';

/**
 * The current screen's search parameters as text (`?group=…&status=…`), and a setter that
 * replaces them. Screens keep list filters and the open record here, so links can be shared.
 * With `replace`, the new parameters take the current history entry's place (Back skips it).
 */
export function useSearchParams(): [
  Record<string, string | undefined>,
  (next: Record<string, string>, options?: { replace?: boolean }) => void,
] {
  const location = useRouterState({ select: (s) => s.location });
  const navigate = useNavigate();
  const search = Object.fromEntries(
    Object.entries(location.search as Record<string, unknown>).map(([k, v]) => [
      k,
      v === undefined || v === null ? undefined : String(v),
    ]),
  );
  return [
    search,
    (next, options) =>
      void navigate({
        to: location.pathname,
        search: next,
        ...(options?.replace ? { replace: true } : {}),
      } as never),
  ];
}
