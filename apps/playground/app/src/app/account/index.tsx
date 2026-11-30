import { useMe, useShell, useUnreadCount } from '@buffcore/app-shell';
import { listConsents } from '@buffcore/contracts/consent';
import { listProfiles } from '@buffcore/contracts/profiles';
import { useRoute } from '@buffcore/sdk/react';
import { router } from 'expo-router';
import { backTo } from '../../account/back.ts';
import { consentedProfiles } from '../../account/consented.ts';
import { AccountView } from '../../screens/AccountView.tsx';

/** A member's account: the profiles and whether their consent is given, devices, the PIN, messages, their data. */
export default function Account() {
  const { api } = useShell();
  const me = useMe();
  const accountId = (me.accounts.find((a) => a.isPrimary) ?? me.accounts[0])?.id ?? '';
  const profiles = useRoute(
    api,
    listProfiles,
    { params: { accountId }, query: { limit: 50 } },
    { enabled: Boolean(accountId) },
  );
  const consents = useRoute(
    api,
    listConsents,
    { params: { accountId }, query: { limit: 100 } },
    { enabled: Boolean(accountId) },
  );
  const given = consentedProfiles(consents.data?.items ?? []);
  return (
    <AccountView
      profiles={(profiles.data?.items ?? []).map((p) => ({ ...p, consented: given.has(p.id) }))}
      unread={useUnreadCount()}
      onConsent={(id) => router.push(`/account/consent/${id}`)}
      onOpen={(place) => router.push(`/account/${place}`)}
      onBack={backTo('/')}
    />
  );
}
