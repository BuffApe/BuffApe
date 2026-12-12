// The OAuth consent page at `/oauth/consent` (S6's `OAUTH_CONSENT_PATH`), once an operator is signed
// in with two-step sign-in: the sign-in library sent them here with its signed request in the
// query. It reads the client's name, and answers Allow or Deny with that request; the server says
// where to go next. A sign-in that may not allow it (too old) is refused: sign in again.
import type { Me } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError, type Client } from '@buffcore/sdk';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { consoleHome, type ProductInfo } from '../../admin-context.ts';
import type { Environment } from '../../components/EnvBadge.tsx';
import { Loading, useDescribeError } from '../../components/states.tsx';
import { GateView } from './AuthCard.tsx';
import { OAuthConsentView } from './OAuthConsentView.tsx';

/** What the page's address says: the signed request, its client, and where it goes back to. */
export function consentRequest(search: string) {
  const query = search.replace(/^\?/, '');
  const params = new URLSearchParams(query);
  const clientId = params.get('client_id');
  let host: string | null = null;
  try {
    host = new URL(params.get('redirect_uri') ?? '').host || null;
  } catch {
    host = null;
  }
  return clientId && host && params.get('sig') ? { query, clientId, host } : null;
}

export interface OAuthConsentProps {
  api: Client;
  product: ProductInfo;
  environment: Environment;
  me: Me;
  onSignOut: () => void;
}

/** Where the browser goes next: the client's return address, or the console. */
export const browser = { go: (url: string) => globalThis.location.assign(url) };

export function OAuthConsent({ api, product, environment, me, onSignOut }: OAuthConsentProps) {
  const t = useT();
  const describe = useDescribeError();
  const request = consentRequest(globalThis.location?.search ?? '');
  const client = useQuery({
    queryKey: ['oauth-client', request?.clientId],
    queryFn: () => api.auth.oauthClient(request?.clientId ?? ''),
    enabled: !!request,
    retry: false,
  });
  const [busy, setBusy] = useState<'allow' | 'deny'>();
  const [error, setError] = useState<string>();

  if (request && client.isPending) {
    return (
      <GateView product={product.name} env={environment} title={t('admin.gate.loading')}>
        <Loading />
      </GateView>
    );
  }
  const answer = async (accept: boolean) => {
    if (!request) return;
    setBusy(accept ? 'allow' : 'deny');
    setError(undefined);
    try {
      browser.go((await api.auth.oauthConsent(accept, request.query)).url);
    } catch (e) {
      setError(
        e instanceof ApiCallError && e.code === 'NOT_AN_OPERATOR'
          ? t('admin.consent.signInAgain')
          : describe(e),
      );
      setBusy(undefined);
    }
  };
  const name = client.data?.client_name;
  return (
    <OAuthConsentView
      product={product.name}
      env={environment}
      client={request && name ? { name, redirectHost: request.host } : null}
      person={{
        name: me.user.name || me.user.email,
        email: me.user.email,
        roles: me.operator?.roles ?? [],
      }}
      {...(busy ? { busy } : {})}
      {...(error ? { error } : {})}
      onAllow={() => void answer(true)}
      onDeny={() => void answer(false)}
      onSignOut={onSignOut}
      onConsole={() => browser.go(consoleHome(product))}
    />
  );
}
