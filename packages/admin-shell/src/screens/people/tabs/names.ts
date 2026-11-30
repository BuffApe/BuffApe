// The names an account's tabs show where its records hold IDs: its members (from the account
// the page already read), its profiles (when the product has them) and, when asked, operators.
// Someone no longer in the account or the console shows as gone, never as an ID.
import { getAccount, listOperators } from '@buffcore/contracts/identity';
import { adminListProfiles } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../../admin-context.ts';

/** The reads a tab waits on: pending, failed (with a retry), or done. */
export interface Read {
  isPending: boolean;
  error: unknown;
  refetch: () => unknown;
}

export function useAccountNames(accountId: string, { operators = false } = {}) {
  const t = useT();
  const { api, product } = useAdmin();
  // The account's page read it (an audited read): a tab takes it from that cache, never again.
  const account = useRoute(api, getAccount, { params: { accountId } }, { staleTime: Infinity });
  const hasProfiles = product.features.includes('profiles');
  const profiles = useRoute(
    api,
    adminListProfiles,
    { query: { accountId, limit: 100 } },
    { enabled: hasProfiles },
  );
  const staff = useRoute(api, listOperators, {}, { enabled: operators });

  const members = new Map(account.data?.members.map((m) => [m.userId, m.name || m.email]));
  const profileNames = new Map(profiles.data?.items.map((p) => [p.id, p.displayName]));
  const operatorNames = new Map(staff.data?.items.map((o) => [o.userId, o.name || o.email]));
  const gone = t('admin.people.gone');
  const reads: Read[] = [
    account,
    ...(hasProfiles ? [profiles] : []),
    ...(operators ? [staff] : []),
  ];

  return {
    reads,
    member: (id: string) => members.get(id) ?? gone,
    operator: (id: string) => operatorNames.get(id) ?? gone,
    /** A profile's name; null once it is deleted. */
    profile: (id: string) => profileNames.get(id) ?? null,
  };
}

export type AccountNames = ReturnType<typeof useAccountNames>;
