// What the wired account screens share: the member's account, its profiles by name, and reading
// a refusal's code.
import { listProfiles } from '@buffcore/contracts/profiles';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { useShell } from '../context.ts';

export { useAccountId } from './scope.tsx';

/** The account's profiles by ID, for naming them (empty until read, or without profiles). */
export function useProfileNames(accountId: string | undefined): ReadonlyMap<string, string> {
  const { api } = useShell();
  const profiles = useRoute(
    api,
    listProfiles,
    { params: { accountId: accountId ?? '' }, query: { limit: 100 } },
    { enabled: Boolean(accountId), retry: false },
  );
  return new Map((profiles.data?.items ?? []).map((p) => [p.id, p.displayName]));
}

/** The refusal's code when the API answered one (`sign_in_again`, `export_expired`, …). */
export const codeOf = (error: unknown): string | undefined =>
  error instanceof ApiCallError ? error.code : undefined;
