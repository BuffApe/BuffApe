import {
  askDeletion,
  askExport,
  cancelPrivacyRequest,
  listPrivacyRequests,
  type PrivacyRequest,
} from '@buffcore/contracts/privacy';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { useExportDownload } from './download.ts';
import { type ExportState, PrivacyView } from './PrivacyView.tsx';
import { codeOf, useAccountId } from './wiring.ts';

export interface PrivacyScreenProps {
  /** The product's hold before a deletion runs (its `privacy.holdDays`); BuffCore's 7 by default. */
  holdDays?: number;
  onBack: () => void;
}

/** The newest export as the screen shows it; a failed ask shows as failed until the next one. */
function exportState(latest: PrivacyRequest | undefined, askFailed: boolean): ExportState {
  if (askFailed || latest?.status === 'failed') return { status: 'failed' };
  if (!latest) return { status: 'none' };
  if (latest.status === 'waiting') return { status: 'waiting' };
  const expiresAt = latest.expiresAt ?? latest.endedAt ?? latest.askedAt;
  const over = latest.status !== 'ready' || Date.parse(expiresAt) <= Date.now();
  return { status: over ? 'expired' : 'ready', expiresAt };
}

/** The account's requests, read again every few seconds while an export is being made. */
function useRequests(accountId: string | undefined) {
  const { api } = useShell();
  const making = (items: readonly PrivacyRequest[] | undefined) =>
    Boolean(items?.some((r) => r.type === 'export' && r.status === 'waiting'));
  return useRoute(
    api,
    listPrivacyRequests,
    { params: { accountId: accountId ?? '' }, query: { limit: 25 } },
    {
      enabled: Boolean(accountId),
      refetchInterval: (query) => (making(query.state.data?.items) ? 5000 : false),
    },
  );
}

/**
 * The app's privacy screen (`/account/privacy`, where the privacy emails link), wired: ask for a
 * copy and download it, delete the account after asking, and keep it during the hold. Asking for
 * either needs a recent sign-in: `sign_in_again` offers to sign in again, then come back here.
 */
export function PrivacyScreen({ holdDays = 7, onBack }: PrivacyScreenProps) {
  const { api, signOut } = useShell();
  const accountId = useAccountId();
  const requests = useRequests(accountId);
  const after = [listPrivacyRequests.path];
  const ask = useAction(api, askExport, after);
  const cancel = useAction(api, cancelPrivacyRequest, after);
  const [signIn, setSignIn] = useState(false);
  const deleteAsk = useDeletionAsk(accountId, () => setSignIn(true));
  // A refusal of a download or a cancel (expired, not ready, hold over): read where it stands.
  const reread = () => void requests.refetch();
  const { downloading, download } = useExportDownload(reread);

  if (requests.error) return <Offline onRetry={() => void requests.refetch()} />;
  if (!accountId || !requests.data) return <Loading />;
  const items = requests.data.items;
  const latest = items.find((r) => r.type === 'export');
  const held = items.find(
    (r) => r.type === 'deletion' && r.profileId === null && r.status === 'waiting',
  );
  const params = { accountId };
  return (
    <PrivacyView
      export={exportState(latest, ask.isError && !needsSignIn(ask.error))}
      onExport={() => ask.mutate({ params }, { onError: (e) => setSignIn(needsSignIn(e)) })}
      onDownload={() => latest && download(latest.id)}
      holdDays={holdDays}
      {...(held?.holdUntil ? { deletion: { holdUntil: held.holdUntil } } : {})}
      {...deleteAsk}
      onCancelDeletion={() =>
        held && cancel.mutate({ params: { requestId: held.id } }, { onError: reread })
      }
      {...(signIn
        ? {
            signInAgain: {
              // Signing out shows sign-in; once signed in, the app opens here again.
              onSignIn: () => {
                setSignIn(false);
                void signOut();
              },
              onClose: () => setSignIn(false),
            },
          }
        : {})}
      {...(busy(ask.isPending, downloading, cancel.isPending) ?? {})}
      onBack={onBack}
    />
  );
}

const needsSignIn = (e: unknown) => codeOf(e) === 'sign_in_again';

/** Deleting the account after asking; `sign_in_again` closes the question to ask for a sign-in. */
function useDeletionAsk(accountId: string | undefined, onSignInAgain: () => void) {
  const { api } = useShell();
  const remove = useAction(api, askDeletion, [listPrivacyRequests.path]);
  const [open, setOpen] = useState(false);
  const confirm = () =>
    remove.mutate(
      { params: { accountId: accountId ?? '' }, body: {} },
      {
        onSuccess: () => setOpen(false),
        onError: (e) => {
          if (!needsSignIn(e)) return;
          setOpen(false);
          onSignInAgain();
        },
      },
    );
  return {
    onDelete: () => {
      remove.reset();
      setOpen(true);
    },
    ...(open
      ? {
          deleting: {
            busy: remove.isPending,
            failed: remove.isError,
            onCancel: () => setOpen(false),
            onConfirm: confirm,
          },
        }
      : {}),
  };
}

/** What is on its way, for the button that shows it. */
function busy(asking: boolean, downloading: boolean, cancelling: boolean) {
  if (asking) return { busy: 'export' as const };
  if (downloading) return { busy: 'download' as const };
  if (cancelling) return { busy: 'cancel' as const };
  return undefined;
}
