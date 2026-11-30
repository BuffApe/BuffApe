import { useNavigate, useRouterState } from '@tanstack/react-router';

/**
 * The current screen's search parameters as text (`?group=…&status=…`), and a setter that
 * replaces them. Screens keep list filters and the open record here, so links can be shared.
 */
export function useSearchParams(): [
  Record<string, string | undefined>,
  (next: Record<string, string>) => void,
] {
  const location = useRouterState({ select: (s) => s.location });
  const navigate = useNavigate();
  const search = Object.fromEntries(
    Object.entries(location.search as Record<string, unknown>).map(([k, v]) => [
      k,
      v === undefined || v === null ? undefined : String(v),
    ]),
  );
  return [search, (next) => void navigate({ to: location.pathname, search: next } as never)];
}
