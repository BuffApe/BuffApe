import { getDevice, leaveDevice, openGate } from '@buffcore/contracts/devices';
import { matchLocale } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { type ReactNode, useState } from 'react';
import { ProfileContext, useShell } from '../context.ts';
import { PausedView } from '../notices/PausedView.tsx';
import { Loading, Offline } from '../states.tsx';
import { GateChoicesView } from './GateChoicesView.tsx';
import { type DeviceProfile, useDeviceMode } from './mode.ts';
import { type GateProps, PickerView } from './PickerView.tsx';

/**
 * A device in profile mode: the picker until a profile is picked, then the product's app as that
 * profile (`useProfile()`). The gate is the only way out, and it signs nobody in: on the member's
 * own device the right PIN leaves profile mode (`POST /v1/device/leave`) and the session already
 * stored there is back; on a paired device it opens the choices, sign in or remove the device.
 * A profile refused because it is paused says so first, then the picker.
 */
export function ProfileMode(props: {
  own: boolean;
  profile: DeviceProfile | null;
  paused: DeviceProfile | null;
  children: ReactNode;
}) {
  const { own, profile, paused, children } = props;
  const devices = useDeviceMode();
  if (profile) return <ProfileContext.Provider value={profile}>{children}</ProfileContext.Provider>;
  if (paused) return <PausedView name={paused.displayName} onOther={devices.unpick} />;
  return <Picker own={own} />;
}

/** The gate as it shows: the PIN so far, and the server's last answer. */
type Gate = Pick<GateProps, 'pin' | 'state' | 'triesLeft' | 'seconds'>;

/** The server refused the PIN: wrong, with the tries left, or locked, with its wait. */
function gateAnswer(error: unknown): Gate | null {
  if (!(error instanceof ApiCallError)) return null;
  const details = error.details ?? {};
  if (error.code === 'pin_wrong')
    return { pin: '', state: 'wrong', triesLeft: Number(details.triesLeft) };
  if (error.code === 'gate_locked')
    return { pin: '', state: 'locked', seconds: Number(details.seconds) };
  return null;
}

/** Refused for the device's sake: the shell already went back to welcome or the picker. */
const handled = (error: unknown) =>
  error instanceof ApiCallError &&
  ['device_unknown', 'profile_not_on_device', 'consent_required'].includes(error.code);

function Picker({ own }: { own: boolean }) {
  const { api, productLocales } = useShell();
  const devices = useDeviceMode();
  const { setLocale } = useLocale();
  const here = useRoute(api, getDevice, {});
  const [gate, setGate] = useState<Gate | null>(null);
  /** On a paired device: the PIN that opened the gate, kept in memory for leaving. */
  const [opened, setOpened] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const length = devices.config.gate.digits;

  const refused = (error: unknown) => {
    const answer = gateAnswer(error);
    if (answer) setGate(answer);
    else if (!handled(error)) setFailed(true);
  };
  const check = async (pin: string) => {
    setGate({ pin, state: 'checking' });
    try {
      if (own) {
        await devices.leave('welcome', () => api.call(leaveDevice, { body: { pin } }));
        return;
      }
      await api.call(openGate, { body: { pin } });
      setGate(null);
      setOpened(pin);
    } catch (error) {
      refused(error);
    }
  };

  if (failed || here.error) {
    const retry = () => {
      setFailed(false);
      setGate(null);
      void here.refetch();
    };
    return <Offline onRetry={retry} />;
  }
  if (here.isPending) return <Loading />;
  if (opened !== null) {
    const back = (answer?: unknown) => {
      setOpened(null);
      if (answer) refused(answer);
    };
    return <Choices pin={opened} onBack={back} />;
  }
  const profiles = here.data.profiles;
  const pick = (id: string) => {
    const profile = profiles.find((p) => p.id === id);
    if (!profile) return;
    void setLocale(matchLocale(profile.locale, productLocales));
    devices.pick(profile);
  };
  const onPin = (pin: string) => {
    if (gate?.state === 'checking' || gate?.state === 'locked') return;
    if (pin.length === length) void check(pin);
    else setGate({ pin, state: 'ready' });
  };
  return (
    <PickerView
      profiles={profiles.map((p) => ({ id: p.id, name: p.displayName }))}
      onPick={pick}
      onGate={() => setGate({ pin: '', state: 'ready' })}
      {...(gate
        ? {
            gate: {
              ...gate,
              length,
              onPin,
              onUnlocked: () => setGate({ pin: '', state: 'ready' }),
              onClose: () => setGate(null),
            },
          }
        : {})}
    />
  );
}

/**
 * The gate opened on a paired device: sign in (the device leaves profile mode, then sign-in), or
 * remove it after asking. Both leave with the PIN that opened the gate. A refusal (the PIN changed
 * meanwhile, or the gate locked) goes back to the picker with the gate showing it.
 */
function Choices({ pin, onBack }: { pin: string; onBack: (refusal?: unknown) => void }) {
  const { api } = useShell();
  const devices = useDeviceMode();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const leave = async (start: 'welcome' | 'sign-in') => {
    if (busy) return;
    setBusy(true);
    try {
      await devices.leave(start, () => api.call(leaveDevice, { body: { pin } }));
    } catch (error) {
      setBusy(false);
      onBack(error);
    }
  };
  return (
    <GateChoicesView
      onSignIn={() => void leave('sign-in')}
      onRemove={() => setAsking(true)}
      onBack={() => onBack()}
      {...(asking
        ? {
            confirm: {
              onConfirm: () => void leave('welcome'),
              onCancel: () => setAsking(false),
              busy,
            },
          }
        : {})}
    />
  );
}
