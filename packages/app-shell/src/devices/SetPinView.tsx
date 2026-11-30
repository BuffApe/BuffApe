import { useLocale, useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  PinPad,
  Text,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { pinLabels } from './pin.ts';

export interface SetPinViewProps {
  /**
   * `enter`: choose the PIN. `confirm`: enter it again. `sign-in`: changing needs a sign-in within
   * the product's minutes (`devices.freshSignInMinutes`), and the last one is older.
   */
  step: 'enter' | 'confirm' | 'sign-in';
  /** Changing the account's PIN rather than setting its first. */
  changing?: boolean;
  /** How many digits the product's PINs have (`devices.gate.digits`). */
  length: number;
  pin: string;
  onPin: (pin: string) => void;
  /** On `confirm`: the two PINs differed. */
  mismatch?: boolean;
  /** Next (`enter`), or save the PIN (`confirm`). */
  onNext: () => void;
  /** On `sign-in`: sign in again, then come back. */
  onSignIn: () => void;
  onBack: () => void;
  busy?: boolean;
  /** Why saving didn't work, in the reader's words. */
  error?: string;
}

/** Set or change the account's PIN, the gate's key: choose it, then enter it again. */
export function SetPinView(props: SetPinViewProps) {
  const { step, changing = false, length, pin, onPin, mismatch = false } = props;
  const { onNext, onSignIn, onBack, busy = false, error } = props;
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  const signIn = step === 'sign-in';
  const intro = signIn
    ? t('shell.devices.setPin.signInIntro')
    : step === 'confirm'
      ? t('shell.devices.setPin.confirm')
      : t('shell.devices.setPin.enter', { length });
  const primary = signIn ? (
    <Button icon="user" onPress={onSignIn}>
      {t('shell.devices.setPin.signIn')}
    </Button>
  ) : (
    <Button onPress={onNext} loading={busy} disabled={pin.length !== length}>
      {t(step === 'confirm' ? 'shell.devices.setPin.save' : 'shell.devices.setPin.next')}
    </Button>
  );
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t(changing ? 'shell.devices.setPin.changeTitle' : 'shell.devices.setPin.title')}
          leading={<IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />}
        />
      }
      actionBar={<ActionBar primary={primary} />}
    >
      <Page width="narrow" align="center">
        {error ? <Banner tone="attention">{error}</Banner> : null}
        <Text {...textDir} align="center">
          {intro}
        </Text>
        {signIn ? null : (
          <PinPad
            length={length}
            value={pin}
            onChange={onPin}
            state={busy ? 'checking' : mismatch ? 'wrong' : 'ready'}
            labels={{ ...pinLabels(t), wrong: t('shell.devices.setPin.mismatch') }}
            locale={locale}
            testID="set-pin"
          />
        )}
      </Page>
    </AppFrame>
  );
}
