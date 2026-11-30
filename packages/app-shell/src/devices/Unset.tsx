import { pairDevice } from '@buffcore/contracts/devices';
import { getMe } from '@buffcore/contracts/identity';
import { ApiCallError } from '@buffcore/sdk';
import { useCallback, useEffect, useState } from 'react';
import { useShell } from '../context.ts';
import { isSignedOut } from '../messages.ts';
import { SignIn } from '../SignIn.tsx';
import { Loading, Offline } from '../states.tsx';
import { EnterCodeView, type EnterCodeViewProps } from './EnterCodeView.tsx';
import { useDeviceMode, useDeviceState } from './mode.ts';
import { WelcomeView } from './WelcomeView.tsx';

/**
 * A device nobody is signed in to and that isn't in profile mode: welcome (sign in, or enter a
 * code from a member's device). It opens straight on sign-in after the gate's "Sign in", or once
 * the member's own device was removed.
 */
export function Unset() {
  const devices = useDeviceMode();
  const { start } = useDeviceState(devices);
  const [step, setStep] = useState<'welcome' | 'sign-in' | 'code'>(start);
  if (step === 'sign-in') return <SignIn withSignUp onBack={() => setStep('welcome')} />;
  if (step === 'code') return <EnterCode onBack={() => setStep('welcome')} />;
  return <WelcomeView onSignIn={() => setStep('sign-in')} onEnterCode={() => setStep('code')} />;
}

/** Why a code didn't pair: the per-IP limit, the server out of reach, else the code itself. */
const pairError = (error: unknown): EnterCodeViewProps['error'] =>
  !(error instanceof ApiCallError) || error.status >= 500
    ? 'offline'
    : error.status === 429
      ? 'tooMany'
      : 'wrong';

/** Enter a member's code and name this device: it becomes a device in profile mode. */
function EnterCode({ onBack }: { onBack: () => void }) {
  const { api } = useShell();
  const devices = useDeviceMode();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<EnterCodeViewProps['error']>();
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const grant = await api.call(pairDevice, { body: { code, name: name.trim() } });
      await devices.enter(grant, false);
    } catch (e) {
      setBusy(false);
      setError(pairError(e));
    }
  };
  return (
    <EnterCodeView
      length={devices.config.pairing.digits}
      code={code}
      onCode={setCode}
      name={name}
      onName={setName}
      onSubmit={() => void submit()}
      onBack={onBack}
      busy={busy}
      {...(error ? { error } : {})}
    />
  );
}

/**
 * The member's own device was removed while in profile mode. The session stored on it is never
 * used again: it is ended (sign-out, the token dropped) and checked gone before the device asks
 * anyone to sign in afresh. Until then this shows loading, or offline with a retry.
 */
export function EndSession() {
  const { api, tokens } = useShell();
  const devices = useDeviceMode();
  const [failed, setFailed] = useState(false);
  const end = useCallback(async () => {
    setFailed(false);
    await api.auth.signOut().catch(() => undefined);
    await tokens.clear();
    const gone = await api.call(getMe, {}).then(() => false, isSignedOut);
    if (gone) await devices.sessionEnded();
    else setFailed(true);
  }, [api, tokens, devices]);
  useEffect(() => {
    void end();
  }, [end]);
  return failed ? <Offline onRetry={() => void end()} /> : <Loading />;
}
