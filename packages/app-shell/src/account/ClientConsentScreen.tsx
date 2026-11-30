import { useEffect, useState } from 'react';
import { useMe, useShell } from '../context.ts';
import { Loading } from '../states.tsx';
import { ClientConsentView } from './ClientConsentView.tsx';
import { useAccountId } from './wiring.ts';

export interface ClientConsentScreenProps {
  /**
   * The page's query as the sign-in library sent it (`/oauth/consent?<query>`), signed: it names
   * the client and where it goes back to, and is sent back unchanged with the answer.
   */
  query: string;
  /** Go where the answer says: back to the client, with a code or a refusal (a full URL). */
  onDone: (url: string) => void;
  /** Leave a page that names no client. */
  onBack: () => void;
}

const hostOf = (url: string | null) => (url && URL.canParse(url) ? new URL(url).host : '');

/**
 * The page a members' AI client sends a member to (the user door), wired: the client's name from
 * the sign-in library, the member's accounts (asked only when there are several), and the answer,
 * after which the browser goes back to the client.
 */
export function ClientConsentScreen({ query, onDone, onBack }: ClientConsentScreenProps) {
  const { api } = useShell();
  const me = useMe();
  const params = new URLSearchParams(query);
  const clientId = params.get('client_id') ?? '';
  // The client's name, or null when the link names none the library knows.
  const [name, setName] = useState<string | null>();
  const [accountId, setAccountId] = useState(useAccountId() ?? '');
  const [busy, setBusy] = useState<'allow' | 'deny'>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    if (!clientId) {
      setName(null);
      return;
    }
    api.auth.oauthClient(clientId).then(
      (found) => live && setName(found.client_name ?? null),
      () => live && setName(null),
    );
    return () => {
      live = false;
    };
  }, [api, clientId]);

  if (name === undefined) return <Loading />;
  const answer = async (accept: boolean) => {
    setBusy(accept ? 'allow' : 'deny');
    setFailed(false);
    try {
      const { url } = await api.auth.oauthConsent(accept, query, accept ? accountId : undefined);
      onDone(url);
    } catch {
      setFailed(true);
      setBusy(undefined);
    }
  };
  return (
    <ClientConsentView
      client={name ? { name, redirectHost: hostOf(params.get('redirect_uri')) } : null}
      person={{ name: me.user.name, email: me.user.email }}
      accounts={me.accounts.map((a) => ({ id: a.id, name: a.displayId }))}
      accountId={accountId}
      onAccount={setAccountId}
      onAllow={() => void answer(true)}
      onDeny={() => (name ? void answer(false) : onBack())}
      failed={failed}
      {...(busy ? { busy } : {})}
    />
  );
}
