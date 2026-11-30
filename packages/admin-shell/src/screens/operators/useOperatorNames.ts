// Operators' names by user ID, for screens that say who made or changed something. Someone not in
// the list is no longer an operator: screens say so, never showing the ID.
import { listOperators } from '@buffcore/contracts/identity';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';

export function useOperatorNames() {
  const { api } = useAdmin();
  const read = useRoute(api, listOperators, {});
  const names: Record<string, string> = Object.fromEntries(
    (read.data?.items ?? []).map((o) => [o.userId, o.name || o.email]),
  );
  /** While the list is read, nobody is called a former operator. */
  return { names, pending: read.isPending };
}
