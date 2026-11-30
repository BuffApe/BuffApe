import { createMyKey, listMyKeys, revokeMyKey } from '@buffcore/contracts/connect';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { useAccountName } from './ClientsScreen.tsx';
import { type KEY_DAYS, KeysView } from './KeysView.tsx';
import { useAccountId } from './wiring.ts';

export interface KeysScreenProps {
  onBack: () => void;
}

type Days = (typeof KEY_DAYS)[number];

/** Copy where the platform lets a page (the web); elsewhere the key stays selectable. */
async function copy(text: string): Promise<boolean> {
  const clipboard = (globalThis.navigator as { clipboard?: Clipboard } | undefined)?.clipboard;
  if (!clipboard) return false;
  return clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

/**
 * The member's API keys for their account, wired: list them, make one (shown this once, then only
 * its start), and revoke one after asking.
 */
export function KeysScreen({ onBack }: KeysScreenProps) {
  const { api } = useShell();
  const accountId = useAccountId();
  const accountName = useAccountName(accountId);
  const keys = useRoute(
    api,
    listMyKeys,
    { params: { accountId: accountId ?? '' } },
    { enabled: Boolean(accountId) },
  );
  const make = useAction(api, createMyKey, [listMyKeys.path]);
  const revoke = useAction(api, revokeMyKey, [listMyKeys.path]);
  const [draft, setDraft] = useState<{ name: string; days: Days } | null>(null);
  const [made, setMade] = useState<{ name: string; secret: string; expiresAt: string } | null>();
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState<string>();

  if (keys.error) return <Offline onRetry={() => void keys.refetch()} />;
  if (accountId && keys.isPending) return <Loading />;
  const closeAsk = () => {
    setAsked(undefined);
    revoke.reset();
  };
  return (
    <KeysView
      accountName={accountName}
      keys={keys.data?.items ?? []}
      onNew={() => {
        make.reset();
        setDraft({ name: '', days: '90' });
      }}
      onRevoke={(id) => {
        revoke.reset();
        setAsked(id);
      }}
      {...(draft && accountId
        ? {
            draft: {
              ...draft,
              onName: (name) => setDraft({ ...draft, name }),
              onDays: (days) => setDraft({ ...draft, days }),
              onClose: () => setDraft(null),
              busy: make.isPending,
              failed: make.isError,
              onMake: () =>
                make.mutate(
                  {
                    params: { accountId },
                    body: { name: draft.name.trim(), expiresInDays: Number(draft.days) },
                  },
                  {
                    onSuccess: ({ key, secret }) => {
                      setDraft(null);
                      setCopied(false);
                      setMade({ name: key.name, secret, expiresAt: key.expiresAt });
                    },
                  },
                ),
            },
          }
        : {})}
      {...(made
        ? {
            once: {
              ...made,
              copied,
              onCopy: () => void copy(made.secret).then(setCopied),
              // After Done the key is gone from the screen: only its start is kept.
              onDone: () => setMade(null),
            },
          }
        : {})}
      {...(asked && accountId
        ? {
            revoking: {
              id: asked,
              busy: revoke.isPending,
              failed: revoke.isError,
              onCancel: closeAsk,
              onConfirm: () =>
                revoke.mutate(
                  { params: { accountId, keyId: asked } },
                  { onSuccess: () => setAsked(undefined) },
                ),
            },
          }
        : {})}
      onBack={onBack}
    />
  );
}
