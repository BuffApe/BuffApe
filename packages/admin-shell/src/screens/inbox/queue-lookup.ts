// What Safety, Support, AI drafts and Alerts look up to put names where the routes give IDs:
// operators (the operators list), profiles (People's profile list, by account: not an audited
// read), API keys (their list), and an account's holder and members (opening the account, an
// audited read: only on pages that are audited already). Each hook reads only what its features
// turned on.
import { listApiKeys } from '@buffcore/contracts/connect';
import { getAccount } from '@buffcore/contracts/identity';
import { adminListProfiles } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useQueries } from '@tanstack/react-query';
import { useAdmin } from '../../admin-context.ts';
import type { Lookup } from './queue-map.ts';
import { useNames } from './useNames.ts';

type Names = Readonly<Record<string, string>>;

/** The names of the profiles in these accounts (with `profiles` on), by profile ID. */
export function useProfileNames(accountIds: readonly (string | null)[]): Names {
  const { api, product } = useAdmin();
  const on = product.features.includes('profiles');
  const ids = on ? [...new Set(accountIds.filter((id): id is string => Boolean(id)))] : [];
  const pages = useQueries({
    queries: ids.map((accountId) => {
      const input = { query: { accountId, limit: 100 } };
      return {
        queryKey: [adminListProfiles.method, adminListProfiles.path, input, api.locale()],
        queryFn: () => api.call(adminListProfiles, input),
      };
    }),
  });
  return Object.fromEntries(
    pages.flatMap((p) => p.data?.items ?? []).map((p) => [p.id, p.displayName]),
  );
}

/** API keys' names (with `api-keys` on), by key ID. */
export function useKeyNames(): Names {
  const { api, product } = useAdmin();
  const keys = useRoute(api, listApiKeys, {}, { enabled: product.features.includes('api-keys') });
  return Object.fromEntries((keys.data?.items ?? []).map((k) => [k.id, k.name]));
}

/**
 * One account's holder and members by name. Opening an account is an audited read, so this is
 * for audited pages only, and never served from the cache.
 */
export function useAccountNames(accountId: string | null) {
  const { api } = useAdmin();
  const account = useRoute(
    api,
    getAccount,
    { params: { accountId: accountId ?? '' } },
    { enabled: Boolean(accountId), staleTime: 0 },
  );
  const members = account.data?.members ?? [];
  const holder = members.find((m) => m.isPrimary) ?? members[0];
  return {
    holder: holder?.name || null,
    members: Object.fromEntries(members.map((m) => [m.userId, m.name])) as Names,
  };
}

/** A product key in words from the catalogs (`admin.inbox.<kind>.<key>`), or the key as it is. */
function useWordOf() {
  const t = useT();
  return (kind: 'flagTypes' | 'categories' | 'fields' | 'refs', key: string) => {
    const id = `admin.inbox.${kind}.${key}`;
    const said = t(id);
    return said === id ? key : said;
  };
}

/** The lookup the mapping functions take, from what the screen read. */
export function useLookup(
  found: {
    profiles?: Names;
    account?: { id: string | null; holder: string | null; members: Names };
  } = {},
): Lookup {
  const t = useT();
  const operators = useNames();
  const word = useWordOf();
  const { profiles = {}, account } = found;
  return {
    operator: (id) => operators[id] ?? t('admin.inbox.assignee.someone'),
    profile: (id) => (id ? (profiles[id] ?? null) : null),
    account: (id) => (id && account?.id === id ? account.holder : null),
    member: (id) => (id ? (account?.members[id] ?? null) : null),
    word,
    someone: (kind) => t(`admin.inbox.from.${kind}`),
  };
}
