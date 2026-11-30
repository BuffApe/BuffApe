// The operators' names by user ID, so the inbox can say who an item is assigned to.
import { listOperators } from '@buffcore/contracts/identity';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import type { Names } from './labels.ts';

/** Empty while loading or if the list can't be read: the screens say "someone else" then. */
export function useNames(): Names {
  const { api } = useAdmin();
  const operators = useRoute(api, listOperators, {});
  return Object.fromEntries(
    (operators.data?.items ?? []).map((o) => [o.userId, o.name || o.email]),
  );
}
