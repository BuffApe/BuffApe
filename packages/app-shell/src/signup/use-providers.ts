import { finishProviderSignIn, getSignInOptions } from '@buffcore/contracts/identity';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { openSignIn, returnAddress, takeReturnError } from './browser';
import type { SignInProvider } from './ProviderButtons.tsx';
import { pkce } from './pkce.ts';

/**
 * Apple and Google on sign-in and sign-up, as the Owner turned them on (`GET /v1/sign-in/options`,
 * which also names sign-up's bot check and the leaked-password mode). `start` opens the provider's sign-in in the browser: the
 * web comes back signed in (or with an error, `failed`); a phone comes back with a one-time code,
 * traded here for its session with the verifier only this app holds (PKCE, `pkce.ts`).
 */
export function useProviders() {
  const { api, tokens, queryClient, productName } = useShell();
  const options = useRoute(api, getSignInOptions, {});
  // A sign-in that came back to the web app with an error: read once.
  const [failed, setFailed] = useState(() => takeReturnError() !== null);

  const start = async (provider: SignInProvider) => {
    setFailed(false);
    const back = returnAddress(productName);
    // A phone binds the code it will come back with to itself; the web needs no code.
    const phone = !back.startsWith('http');
    const { verifier, challenge } = pkce();
    const to = encodeURIComponent(phone ? `${back}?challenge=${challenge}` : back);
    const came = await openSignIn(`${api.baseUrl}/v1/sign-in/${provider}/start?to=${to}`, back);
    // Closed by the person: back where they were.
    if (came === null) return;
    const code = new URL(came).searchParams.get('signin');
    if (!code) return setFailed(true);
    try {
      const { token } = await api.call(finishProviderSignIn, { body: { code, verifier } });
      await tokens.set(token);
      await queryClient.resetQueries();
    } catch {
      setFailed(true);
    }
  };

  return {
    providers: options.data?.providers ?? [],
    botCheck: options.data?.botCheck ?? null,
    /** Unknown while the options load: nothing is checked until then. */
    leakedPasswords: options.data?.leakedPasswords,
    start,
    failed,
  };
}
