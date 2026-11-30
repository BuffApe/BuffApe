import { setPin } from '@buffcore/contracts/devices';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useState } from 'react';
import { useAccountId } from '../account/scope.tsx';
import { useShell } from '../context.ts';
import { errorText } from '../messages.ts';
import { SignIn } from '../SignIn.tsx';
import { useDeviceMode } from './mode.ts';
import { SetPinView } from './SetPinView.tsx';

type Step = 'enter' | 'confirm' | 'sign-in' | 'signing-in';

/**
 * Set or change the account's PIN, the gate's key: choose it, enter it again, save. The server
 * wants a recent sign-in for that (`sign_in_again` otherwise): then the member signs in again and
 * the PIN they chose is saved without typing it twice more. The PIN stays in memory only.
 */
export function PinFlow(props: {
  accountId: string;
  changing?: boolean;
  onDone: () => void;
  onBack: () => void;
}) {
  const { accountId, changing = false, onDone, onBack } = props;
  const t = useT();
  const { api } = useShell();
  const length = useDeviceMode().config.gate.digits;
  const [step, setStep] = useState<Step>('enter');
  const [first, setFirst] = useState('');
  const [again, setAgain] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (pin: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await api.call(setPin, { params: { accountId }, body: { pin } });
      onDone();
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiCallError && e.code === 'sign_in_again') setStep('sign-in');
      else setError(errorText(e, t));
    }
  };
  const next = () => {
    if (step === 'enter') {
      setStep('confirm');
      setAgain('');
    } else if (again !== first) {
      setMismatch(true);
      setAgain('');
    } else void save(first);
  };

  if (step === 'signing-in') {
    const signedIn = () => {
      setStep('confirm');
      void save(first);
    };
    return <SignIn onBack={() => setStep('sign-in')} onSignedIn={signedIn} />;
  }
  const restart = () => {
    setStep('enter');
    setFirst('');
    setMismatch(false);
  };
  const typed = (pin: string) => {
    setError(undefined);
    if (step === 'enter') setFirst(pin);
    else {
      setMismatch(false);
      setAgain(pin);
    }
  };
  return (
    <SetPinView
      step={step}
      changing={changing}
      length={length}
      pin={step === 'enter' ? first : again}
      onPin={typed}
      mismatch={mismatch}
      onNext={next}
      onSignIn={() => setStep('signing-in')}
      onBack={step === 'confirm' ? restart : onBack}
      busy={busy}
      {...(error ? { error } : {})}
    />
  );
}

/** The explicit account, or the account the member acts for. */
export function useDeviceAccountId(accountId?: string): string {
  const selected = useAccountId();
  const account = accountId ?? selected;
  if (!account) throw new Error('Profile mode needs a member with an account.');
  return account;
}

/** Change the account's PIN (the gate's key), for a signed-in member. */
export function ChangePinScreen({ onBack, accountId }: { onBack: () => void; accountId?: string }) {
  const account = useDeviceAccountId(accountId);
  return <PinFlow accountId={account} changing onDone={onBack} onBack={onBack} />;
}
