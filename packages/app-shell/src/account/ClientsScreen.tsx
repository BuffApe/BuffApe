import { listMyAiClients, revokeMyAiClient } from '@buffcore/contracts/connect';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useMe, useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { ClientsView } from './ClientsView.tsx';
import { useAccountId } from './wiring.ts';

export interface ClientsScreenProps {
  /** The member's API keys (KeysScreen). */
  onKeys: () => void;
  onBack: () => void;
}

/** The member's account by name: its display ID (accounts have no other name). */
export function useAccountName(accountId: string | undefined): string {
  return useMe().accounts.find((a) => a.id === accountId)?.displayId ?? '';
}

/** The AI clients a member allowed in their account, wired: list them, disconnect one after asking. */
export function ClientsScreen({ onKeys, onBack }: ClientsScreenProps) {
  const { api } = useShell();
  const accountId = useAccountId();
  const accountName = useAccountName(accountId);
  const clients = useRoute(
    api,
    listMyAiClients,
    { params: { accountId: accountId ?? '' } },
    { enabled: Boolean(accountId) },
  );
  const revoke = useAction(api, revokeMyAiClient, [listMyAiClients.path]);
  const [asked, setAsked] = useState<string>();

  if (clients.error) return <Offline onRetry={() => void clients.refetch()} />;
  if (accountId && clients.isPending) return <Loading />;
  const close = () => {
    setAsked(undefined);
    revoke.reset();
  };
  return (
    <ClientsView
      accountName={accountName}
      clients={clients.data?.items ?? []}
      onRevoke={(id) => {
        revoke.reset();
        setAsked(id);
      }}
      {...(asked && accountId
        ? {
            revoking: {
              id: asked,
              busy: revoke.isPending,
              failed: revoke.isError,
              onCancel: close,
              onConfirm: () =>
                revoke.mutate(
                  { params: { accountId, clientId: asked } },
                  { onSuccess: () => setAsked(undefined) },
                ),
            },
          }
        : {})}
      onKeys={onKeys}
      onBack={onBack}
    />
  );
}
