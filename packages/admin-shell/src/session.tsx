// Who is signed in: sign-in, two-step sign-in and its first-time setup, a first passkey while
// they're required, then the console.
import { OAUTH_CONSENT_PATH } from '@buffcore/contracts/connect';
import { getMe } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError, type Client } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useState } from 'react';
import { AdminContext, type AdminContextValue, type ProductInfo } from './admin-context.ts';
import type { Environment } from './components/EnvBadge.tsx';
import { ErrorState, Loading } from './components/states.tsx';
import type { PlacedScreen } from './registry.ts';
import { AddPasskeyScreen } from './screens/sign-in/AddPasskeyScreen.tsx';
import { GateView } from './screens/sign-in/AuthCard.tsx';
import { NotOperatorView } from './screens/sign-in/NotOperatorView.tsx';
import { OAuthConsent } from './screens/sign-in/OAuthConsent.tsx';
import { SignInScreen } from './screens/sign-in/SignInScreen.tsx';
import { useStep } from './screens/sign-in/steps.ts';
import { TwoFactorSetupView } from './screens/sign-in/TwoFactorSetupView.tsx';
import { Console } from './shell/Console.tsx';

interface GateProps {
  api: Client;
  product: ProductInfo;
  environment: Environment;
}

interface Secret {
  qr: string;
  secret: string;
  backupCodes: string[];
}

function TwoFactorSetupScreen({
  api,
  product,
  environment,
  onDone,
  onSignOut,
}: GateProps & { onDone: () => Promise<unknown>; onSignOut: () => void }) {
  const [secret, setSecret] = useState<Secret>();
  const s = useStep();
  return (
    <TwoFactorSetupView
      product={product.name}
      env={environment}
      step={secret ? 'scan' : 'password'}
      busy={s.busy}
      {...(s.error ? { error: s.error } : {})}
      {...(secret ?? {})}
      onStart={(password) =>
        s.run(async () => {
          const { totpURI, backupCodes } = await api.auth.enableTwoFactor(password);
          const qr = await QRCode.toDataURL(totpURI, { margin: 1, width: 352 });
          setSecret({ qr, secret: new URL(totpURI).searchParams.get('secret') ?? '', backupCodes });
        })
      }
      onVerify={(code) =>
        s.run(async () => {
          await api.auth.verifyTotp(code);
          await onDone();
        })
      }
      onSignOut={onSignOut}
    />
  );
}

const signedOut = (error: unknown) => error instanceof ApiCallError && error.status === 401;

export interface SessionGateProps extends GateProps {
  release?: string | undefined;
  screens: readonly PlacedScreen[];
  /** What the product told `createAdmin` beyond its screens; read with `useAdmin()`. */
  extras: Pick<AdminContextValue, 'appUrl' | 'contentKinds' | 'people' | 'inboxKinds' | 'overview'>;
}

/**
 * Sign-in first; operators without two-step sign-in set it up; while passkeys are required, a
 * sign-in without one adds one; then the console.
 */
export function SessionGate({
  api,
  product,
  environment,
  release,
  screens,
  extras,
}: SessionGateProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const me = useRoute(api, getMe, {}, { retry: false });
  const refetch = () => me.refetch();
  const signOut = async () => {
    await api.auth.signOut().catch(() => undefined);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[1] !== getMe.path });
    await me.refetch();
  };
  const gate = { api, product, environment };

  if (me.isPending) {
    return (
      <GateView product={product.name} env={environment} title={t('admin.gate.loading')}>
        <Loading />
      </GateView>
    );
  }
  if (me.error) {
    if (signedOut(me.error)) return <SignInScreen {...gate} onSignedIn={refetch} />;
    return (
      <GateView product={product.name} env={environment} title={t('admin.gate.unavailable')}>
        <ErrorState error={me.error} onRetry={() => void refetch()} />
      </GateView>
    );
  }
  const data = me.data;
  if (!data.operator) {
    return (
      <NotOperatorView
        product={product.name}
        env={environment}
        email={data.user.email}
        onSignOut={() => void signOut()}
      />
    );
  }
  if (data.operator.needsTwoFactor) {
    return <TwoFactorSetupScreen {...gate} onDone={refetch} onSignOut={() => void signOut()} />;
  }
  if (data.operator.passkeyNeeded) {
    return <AddPasskeyScreen {...gate} onDone={refetch} onSignOut={() => void signOut()} />;
  }
  // An MCP client asking to act as this operator: the consent page, outside the console.
  if (globalThis.location?.pathname === OAUTH_CONSENT_PATH) {
    return <OAuthConsent {...gate} me={data} onSignOut={() => void signOut()} />;
  }
  return (
    <AdminContext.Provider
      value={{
        api,
        product,
        environment,
        me: data,
        signOut,
        ...extras,
        ...(release ? { release } : {}),
      }}
    >
      <Console screens={screens} />
    </AdminContext.Provider>
  );
}
