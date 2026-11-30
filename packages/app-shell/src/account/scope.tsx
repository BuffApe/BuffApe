import type { Me, Right } from '@buffcore/contracts/identity';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { ShellContext, useMe, useShell } from '../context.ts';
import { usePartRights } from './part-rights.ts';

interface AccountSwitch {
  accountId: string | undefined;
  /** Select a membership with a role, or pass undefined to restore the default. */
  setAccountId: (id: string | undefined) => boolean;
}

type AccountSelection = AccountSwitch & { rights: Me['accounts'] | undefined };

const AccountContext = createContext<AccountSelection | null>(null);
const defaultAccount = (accounts: Me['accounts']) =>
  (accounts.find((a) => a.role && a.isPrimary) ?? accounts.find((a) => a.role))?.id;

/** The member's selected account, or their default. */
export function useAccountId(): string | undefined {
  const { accounts } = useMe();
  return useContext(AccountContext)?.accountId ?? defaultAccount(accounts);
}

/** Check the signed-in person's account and part rights from `GET /v1/me`. */
export function useCan(): (
  key: string,
  scope?: { accountId: string; part?: Right['part'] },
) => boolean {
  const { accounts, user } = useMe();
  const selection = useContext(AccountContext);
  const accountId = selection?.accountId ?? defaultAccount(accounts);
  const rights = selection ? selection.rights : accounts;
  const readPart = usePartRights(user.id);
  return (key, scope) => {
    const account = rights?.find(({ id }) => id === (scope?.accountId ?? accountId));
    const part = scope?.part;
    const effective = account?.effectiveCan;
    if (!part && effective) return effective.account.includes(key);
    if (!effective && account?.can?.includes(key)) return true;
    if (!part || !account) return false;
    const local = (effective?.parts ?? account.partRights)?.find(
      (grant) => grant.part.type === part.type && grant.part.id === part.id,
    );
    const grant = local ?? (effective ? readPart(part, account.id) : undefined);
    return grant?.can.includes(key) ?? false;
  };
}

/** Use with `useMe().accounts` to let a signed-in member choose which account to act for. */
export function useAccountSwitch(): AccountSwitch {
  const scope = useContext(AccountContext);
  if (!scope) throw new Error('useAccountSwitch is only available in the signed-in app.');
  return scope;
}

export function AccountScope({
  children,
  refreshMe,
}: {
  children: ReactNode;
  refreshMe: () => Promise<Me['accounts'] | undefined>;
}) {
  const shell = useShell();
  const { accounts, operator } = useMe();
  const [selected, select] = useState<string>();
  const [refresh, setRefresh] = useState<{
    read: ReturnType<typeof refreshMe>;
    previous: Me['accounts'];
    fresh?: Me['accounts'];
  }>();
  const canSelect = (id: string) =>
    !operator && !shell.preview && accounts.some((a) => a.id === id && a.role);
  const active = selected !== undefined && canSelect(selected) ? selected : undefined;
  useEffect(() => {
    if (selected !== active) select(active);
  }, [active, selected]);
  // The refetch can finish before the query observer renders its new account list.
  const rights = refresh
    ? refresh.fresh && (accounts === refresh.previous ? refresh.fresh : accounts)
    : accounts;
  const value: AccountSelection = {
    accountId: active ?? defaultAccount(accounts),
    rights,
    setAccountId(id: string | undefined) {
      if (id !== undefined && !canSelect(id)) return false;
      if (id === active) return true;
      select(id);
      const read = refreshMe();
      setRefresh({ read, previous: accounts });
      void read.then((fresh) => {
        if (fresh)
          setRefresh((pending) => (pending?.read === read ? { ...pending, fresh } : pending));
      });
      return true;
    },
  };
  const scoped = useMemo(
    () => (active === undefined ? shell : { ...shell, api: shell.api.withAccount(active) }),
    [shell, active],
  );
  return (
    <AccountContext.Provider value={value}>
      <ShellContext.Provider value={scoped}>{children}</ShellContext.Provider>
    </AccountContext.Provider>
  );
}
