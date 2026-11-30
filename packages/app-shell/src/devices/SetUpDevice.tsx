import { createDevice, createPairingCode, getPin, removeDevice } from '@buffcore/contracts/devices';
import { listProfiles } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { errorText } from '../messages.ts';
import { Loading, Offline } from '../states.tsx';
import { useDeviceMode } from './mode.ts';
import { PinFlow, useDeviceAccountId } from './PinFlow.tsx';
import { ShowCodeView } from './ShowCodeView.tsx';
import { ThisDeviceView } from './ThisDeviceView.tsx';

export interface SetUpDeviceScreenProps {
  /** Leave the screen: back, or done once another device has its code. */
  onBack: () => void;
  /** The account whose profiles use the device. Defaults to the account the member acts for. */
  accountId?: string;
}

/**
 * A signed-in member sets up a device for profiles: who may use it and its name, then this device
 * into profile mode (it opens on the picker), or a code for another device. The account's PIN
 * comes first when it has none.
 */
export function SetUpDeviceScreen({ onBack, accountId }: SetUpDeviceScreenProps) {
  const account = useDeviceAccountId(accountId);
  const { api } = useShell();
  const profiles = useRoute(api, listProfiles, {
    params: { accountId: account },
    query: { limit: 100 },
  });
  const pin = useRoute(api, getPin, { params: { accountId: account } });
  const [settingPin, setSettingPin] = useState(false);
  if (profiles.error || pin.error) {
    const retry = () => void Promise.all([profiles.refetch(), pin.refetch()]);
    return <Offline onRetry={retry} />;
  }
  if (!profiles.data || !pin.data) return <Loading />;
  if (settingPin) {
    const done = () => {
      setSettingPin(false);
      void pin.refetch();
    };
    return <PinFlow accountId={account} onDone={done} onBack={() => setSettingPin(false)} />;
  }
  return (
    <SetUp
      accountId={account}
      profiles={profiles.data.items}
      pinSet={pin.data.set}
      onSetPin={() => setSettingPin(true)}
      onPinMissing={() => void pin.refetch()}
      onBack={onBack}
    />
  );
}

interface SetUpProps {
  accountId: string;
  profiles: readonly { id: string; displayName: string }[];
  pinSet: boolean;
  onSetPin: () => void;
  onPinMissing: () => void;
  onBack: () => void;
}

/** This device or another one: the choices, then the grant or the code. */
function SetUp({ accountId, profiles, pinSet, onSetPin, onPinMissing, onBack }: SetUpProps) {
  const t = useT();
  const { api } = useShell();
  const devices = useDeviceMode();
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [code, setCode] = useState<{ code: string; expiresAt: string }>();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiCallError && e.code === 'pin_required') onPinMissing();
      setError(errorText(e, t));
    }
    setBusy(false);
  };
  /** This device: its grant is stored, or the device is removed again and nothing changes. */
  const start = () =>
    run(async () => {
      const body = { name: name.trim(), profileIds: selected };
      const grant = await api.call(createDevice, { params: { accountId }, body });
      await devices.enter(grant, true).catch(async (e: unknown) => {
        await api.call(removeDevice, { params: { deviceId: grant.device.id } }).catch(() => {});
        throw e;
      });
    });
  const newCode = () =>
    run(async () => {
      const body = { profileIds: selected };
      setCode(await api.call(createPairingCode, { params: { accountId }, body }));
    });

  if (code) {
    const names = profiles.filter((p) => selected.includes(p.id)).map((p) => p.displayName);
    return (
      <ShowCodeView
        {...code}
        profiles={names}
        onNewCode={() => void newCode()}
        onDone={onBack}
        onBack={() => setCode(undefined)}
        busy={busy}
      />
    );
  }
  const toggle = (id: string, on: boolean) =>
    setSelected((now) => (on ? [...now, id] : now.filter((x) => x !== id)));
  return (
    <ThisDeviceView
      profiles={profiles.map((p) => ({ id: p.id, name: p.displayName }))}
      selected={selected}
      onToggle={toggle}
      name={name}
      onName={setName}
      pinSet={pinSet}
      onSetPin={onSetPin}
      onStart={() => void start()}
      onAnotherDevice={() => void newCode()}
      onBack={onBack}
      busy={busy}
      {...(error ? { error } : {})}
    />
  );
}
