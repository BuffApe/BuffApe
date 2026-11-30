// The roles that may approve, in words, for the rules editor and Approvals: the Owner first (an
// Owner may always approve), then the product's operator roles.
import { listOperators } from '@buffcore/contracts/identity';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useRoleLabel } from '../../hooks.ts';
import type { RuleRole } from './types.ts';
import { OWNER } from './words.ts';

export function useRuleRoles(): RuleRole[] {
  const { api, me } = useAdmin();
  const label = useRoleLabel();
  const operators = useRoute(api, listOperators, {});
  // An approver who isn't an Owner can't read the operators list: their own roles, then.
  const known = operators.data?.availableRoles ?? me.operator?.roles ?? [];
  const roles = known.filter((r) => r !== OWNER);
  return [OWNER, ...roles].map((key) => ({ key, title: label(key) }));
}
