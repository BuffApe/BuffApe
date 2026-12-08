// The console's language once the signed-in member is known: a choice the person saved in this
// browser wins; else their member locale (`PATCH /v1/me`, `users.locale`) if it is one of the nine;
// else their browser's language. English shows until the language arrives.
import type { Me } from '@buffcore/contracts/identity';
import { personLanguage } from '@buffcore/i18n';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useEffect } from 'react';
import { stored } from '../admin-context.ts';

/** Follow the member's stored locale while the person has not chosen one in this browser. */
export function useMemberLanguage(
  queryClient: QueryClient,
  meKey: QueryKey,
  show: (locale: string) => void,
): void {
  useEffect(() => {
    let followed: string | undefined;
    const follow = () => {
      // `useRoute` keys a read by its input and language too: match `meKey`'s start, newest first.
      const reads = queryClient.getQueryCache().findAll({ queryKey: meKey });
      const newest = reads
        .filter((query) => query.state.data !== undefined)
        .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
      const member = (newest?.state.data as Me | undefined)?.user.locale ?? undefined;
      if (!member || member === followed || stored.get('locale')) return;
      followed = member;
      show(personLanguage(member, globalThis.navigator?.languages));
    };
    follow();
    return queryClient.getQueryCache().subscribe(follow);
  }, [queryClient, meKey, show]);
}
