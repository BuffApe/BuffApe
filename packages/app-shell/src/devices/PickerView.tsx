import { useLocale, useT } from '@buffcore/i18n/react';
import { formatWait, type PickerProfile, ProfileGate, ProfilePicker } from '@buffcore/ui';
import { pinLabels, useLockedUntil } from './pin.ts';

/** The gate, open over the picker. The PIN is checked on the server (`POST /v1/device/gate`). */
export interface GateProps {
  /** How many digits the product's PINs have (`devices.gate.digits`). */
  length: number;
  pin: string;
  onPin: (pin: string) => void;
  /** `wrong`: the answer was `pin_wrong` with `triesLeft`; `locked`: `gate_locked` with `seconds`. */
  state: 'ready' | 'checking' | 'wrong' | 'locked';
  triesLeft?: number;
  /** While locked: the seconds the server said to wait. */
  seconds?: number;
  /** The wait is over: the keys work again. */
  onUnlocked?: () => void;
  onClose: () => void;
}

export interface PickerViewProps {
  /** The profiles that may use this device now (`GET /v1/device`). */
  profiles: readonly PickerProfile[];
  onPick: (id: string) => void;
  /** Open the gate. */
  onGate: () => void;
  /** Present while the gate is open. */
  gate?: GateProps;
}

/**
 * Who's using this device, and the gate at the top end. The product names the gate by overriding
 * `shell.devices.gate.button` and `shell.devices.gate.title` (a tutoring app: "Grown-ups").
 */
export function PickerView({ profiles, onPick, onGate, gate }: PickerViewProps) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <>
      <ProfilePicker
        title={t('shell.devices.picker.title')}
        profiles={profiles}
        onPick={onPick}
        gateLabel={t('shell.devices.gate.button')}
        onGate={onGate}
        locale={locale}
        testID="picker"
      />
      {gate ? <Gate {...gate} /> : null}
    </>
  );
}

function Gate({ length, pin, onPin, state, triesLeft, seconds, onUnlocked, onClose }: GateProps) {
  const t = useT();
  const { locale } = useLocale();
  const lockedUntil = useLockedUntil(state === 'locked' ? seconds : undefined);
  return (
    <ProfileGate
      title={t('shell.devices.gate.title')}
      message={t('shell.devices.gate.message')}
      onClose={onClose}
      closeLabel={t('shell.devices.gate.close')}
      length={length}
      value={pin}
      onChange={onPin}
      state={state}
      {...(lockedUntil === undefined ? {} : { lockedUntil })}
      {...(onUnlocked ? { onUnlocked } : {})}
      labels={{
        ...pinLabels(t),
        wrong: t('shell.devices.gate.wrong', { tries: triesLeft ?? 0 }),
        locked: (_time, left) => t('shell.devices.gate.locked', { time: formatWait(left, locale) }),
      }}
      locale={locale}
      testID="gate"
    />
  );
}
