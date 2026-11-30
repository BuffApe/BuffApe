// People › Account › Consent, wired: the account's consent records, read only, newest first. Kinds
// show by their labels in the reader's language (the product's catalog, through the API); methods
// by the product's names (`admin.consent.method.<key>` in its catalog), or by key when it gives
// none; people show by name.
import { adminListConsents, listConsentKinds } from '@buffcore/contracts/consent';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../../admin-context.ts';
import { usePagedRoute } from '../../../hooks.ts';
import { ConsentView } from './ConsentView.tsx';
import { useAccountNames } from './names.ts';
import { LoadMore, waiting } from './reads.tsx';
import type { ConsentRow } from './types.ts';

/** A catalog's name for a key, or the key itself. */
function useNamed() {
  const t = useT();
  return (prefix: string, key: string) => {
    const name = t(`${prefix}.${key}`);
    return name === `${prefix}.${key}` ? key : name;
  };
}

export function ConsentTab({ id }: { id: string }) {
  const t = useT();
  const { api } = useAdmin();
  const named = useNamed();
  const names = useAccountNames(id);
  const kinds = useRoute(api, listConsentKinds, {});
  const labels = new Map(kinds.data?.kinds.map((k) => [k.key, k.label]));
  const list = usePagedRoute(api, adminListConsents, { limit: 50 }, { accountId: id });
  const consents: ConsentRow[] = list.items.map((c) => ({
    id: c.id,
    kind: labels.get(c.kind) ?? c.kind,
    profile: c.profileId ? (names.profile(c.profileId) ?? t('admin.people.gone')) : null,
    method: named('admin.consent.method', c.method),
    textVersion: c.text.versionNo,
    textLocale: c.text.locale,
    givenBy: names.member(c.givenBy),
    givenAt: c.givenAt,
    withdrawnAt: c.withdrawnAt,
    withdrawnBy: c.withdrawnBy ? names.member(c.withdrawnBy) : null,
  }));
  return (
    <>
      <ConsentView consents={consents} {...waiting([list, kinds, ...names.reads])} />
      <LoadMore list={list} />
    </>
  );
}
