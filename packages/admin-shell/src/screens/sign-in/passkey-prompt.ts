// Passkeys in the browser: the sign-in library's passkey endpoints (`/v1/auth/passkey/*`) around the
// browser's own WebAuthn prompt, and where that prompt stands for the views (`PasskeyState`).
import { ApiCallError, type Client } from '@buffcore/sdk';
import { useRef, useState } from 'react';
import type { PasskeyState } from './PasskeyParts.tsx';

/** One of the library's passkey endpoints, signed in as every call is; a refusal throws. */
async function passkeyCall<T>(api: Client, path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const res = await api.fetch(`${api.baseUrl}/v1/auth/passkey/${path}`, init);
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) throw new ApiCallError(res.status, (data ?? {}) as Record<string, never>);
  return data as T;
}

/** Sign in with a passkey: the browser's prompt, then the server's check, which sets the session. */
export async function signInWithPasskey(api: Client, signal: AbortSignal): Promise<void> {
  const options = await passkeyCall<PublicKeyCredentialRequestOptionsJSON>(
    api,
    'generate-authenticate-options',
  );
  const credential = (await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
    signal,
  })) as PublicKeyCredential;
  await passkeyCall(api, 'verify-authentication', { response: credential.toJSON() });
}

/** Add a passkey on this device under this name, for the signed-in operator. */
export async function addPasskey(api: Client, name: string, signal: AbortSignal): Promise<void> {
  const options = await passkeyCall<PublicKeyCredentialCreationOptionsJSON>(
    api,
    'generate-register-options',
  );
  const credential = (await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
    signal,
  })) as PublicKeyCredential;
  await passkeyCall(api, 'verify-registration', { response: credential.toJSON(), name });
}

/**
 * Where a passkey prompt stands, and the way to run or stop one. The person closing the browser's
 * window is `cancelled`; anything else that goes wrong (the browser, the server) is `failed`.
 * Stopping it from the page goes back to `idle`.
 */
export function usePasskeyPrompt() {
  const [state, setState] = useState<PasskeyState>('idle');
  const running = useRef<AbortController | null>(null);
  const run = async (fn: (signal: AbortSignal) => Promise<void>): Promise<boolean> => {
    const controller = new AbortController();
    running.current = controller;
    setState('waiting');
    try {
      await fn(controller.signal);
      setState('idle');
      return true;
    } catch (error) {
      if (controller.signal.aborted) setState('idle');
      else setState(isClosed(error) ? 'cancelled' : 'failed');
      return false;
    }
  };
  const cancel = () => {
    running.current?.abort();
    setState('idle');
  };
  return { state, run, cancel };
}

/** The browser says `NotAllowedError` when its window is closed (or times out) before confirming. */
const isClosed = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { name?: unknown }).name === 'NotAllowedError';
