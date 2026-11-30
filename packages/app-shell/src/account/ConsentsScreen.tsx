import {
  type Consent,
  listConsentKinds,
  listConsents,
  withdrawConsent,
} from '@buffcore/contracts/consent';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useMe, useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { type ConsentItem, ConsentsView } from './ConsentsView.tsx';
import { useAccountId, useProfileNames } from './wiring.ts';

export interface ConsentsScreenProps {
  onBack: () => void;
}

/** The consents given in the account, wired: newest first, and withdrawing one after asking. */
export function ConsentsScreen({ onBack }: ConsentsScreenProps) {
  const t = useT();
  const { api } = useShell();
  const me = useMe();
  const accountId = useAccountId();
  const profiles = useProfileNames(accountId);
  const kinds = useRoute(api, listConsentKinds, {});
  const consents = useRoute(
    api,
    listConsents,
    { params: { accountId: accountId ?? '' }, query: { limit: 100 } },
    { enabled: Boolean(accountId) },
  );
  const withdraw = useAction(api, withdrawConsent, [listConsents.path]);
  const [asked, setAsked] = useState<string>();

  const failed = consents.error ?? kinds.error;
  if (failed)
    return <Offline onRetry={() => void Promise.all([consents.refetch(), kinds.refetch()])} />;
  if ((accountId && consents.isPending) || kinds.isPending) return <Loading />;

  // The list names the members who gave or withdrew; one since gone from the account reads "someone".
  const names = consents.data?.names ?? {};
  const who = (userId: string) =>
    names[userId] ?? (userId === me.user.id ? me.user.name : t('shell.account.consents.someone'));
  const item = (c: Consent): ConsentItem => {
    const about = c.profileId ? profiles.get(c.profileId) : undefined;
    const kind = kinds.data?.kinds.find((k) => k.key === c.kind);
    return {
      id: c.id,
      label: kind?.label ?? c.kind,
      ...(about ? { about } : {}),
      required: kind?.required ?? false,
      givenBy: who(c.givenBy),
      givenAt: c.givenAt,
      ...(c.withdrawnAt
        ? { withdrawnAt: c.withdrawnAt, withdrawnBy: who(c.withdrawnBy ?? c.givenBy) }
        : {}),
    };
  };
  const close = () => {
    setAsked(undefined);
    withdraw.reset();
  };
  return (
    <ConsentsView
      consents={(consents.data?.items ?? []).map(item)}
      onWithdraw={(id) => {
        withdraw.reset();
        setAsked(id);
      }}
      {...(asked
        ? {
            withdrawing: {
              id: asked,
              busy: withdraw.isPending,
              failed: withdraw.isError,
              onCancel: close,
              onConfirm: () =>
                withdraw.mutate(
                  { params: { consentId: asked } },
                  { onSuccess: () => setAsked(undefined) },
                ),
            },
          }
        : {})}
      onBack={onBack}
    />
  );
}
