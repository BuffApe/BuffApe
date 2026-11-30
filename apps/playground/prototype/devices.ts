// Devices and the gate (v0.5, version A) as scenes and flows: a device that isn't set up, pairing
// with a code, a member turning this device into profile mode, the picker with its gate (wrong,
// locked), the gate's choices on a paired device, and setting the PIN. Added in `scenes.ts`.
import type { Flow, Frame, SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import { deviceName, expiresIn, gate, pairing, pairingCode, profiles } from './data/devices.ts';

type Scene = SceneInput<{ app: typeof app }>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};

const enterCode = {
  length: pairing.digits,
  code: '4829',
  onCode: tap,
  name: deviceName,
  onName: tap,
  onSubmit: tap,
  onBack: tap,
};
const showCode = {
  code: pairingCode,
  expiresAt: expiresIn(pairing.minutes),
  profiles: profiles.slice(0, 2).map((p) => p.name),
  onNewCode: tap,
  onDone: tap,
  onBack: tap,
};
const thisDevice = {
  profiles,
  selected: ['p_mila', 'p_tomas'],
  onToggle: tap,
  name: deviceName,
  onName: tap,
  pinSet: true,
  onSetPin: tap,
  onStart: tap,
  onAnotherDevice: tap,
  onBack: tap,
};
const picker = { profiles, onPick: tap, onGate: tap };
const pin = { length: gate.digits, onPin: tap, onClose: tap };
const choices = { onSignIn: tap, onRemove: tap, onBack: tap };
const setPin = { length: gate.digits, onPin: tap, onNext: tap, onSignIn: tap, onBack: tap };

/** A devices scene: its key and title prefixed, its props checked against its view. */
const view = <N extends keyof typeof app>(
  key: string,
  title: string,
  name: N,
  props: PropsOf<(typeof app)[N]>,
  frame?: Frame,
): Scene =>
  ({
    key: `devices-${key}`,
    title: `Devices · ${title}`,
    surface: 'app',
    view: name,
    props,
    ...(frame ? { frame } : {}),
  }) as Scene;

export const devicesScenes: Scene[] = [
  view('welcome', "this device isn't set up", 'WelcomeView', { onSignIn: tap, onEnterCode: tap }),
  view('enter-code', 'enter a code', 'EnterCodeView', enterCode),
  view('enter-code-wrong', "enter a code, it didn't work", 'EnterCodeView', {
    ...enterCode,
    code: '482971',
    error: 'wrong',
  }),
  view('show-code', 'show a code', 'ShowCodeView', showCode),
  view('show-code-expired', 'show a code, expired', 'ShowCodeView', {
    ...showCode,
    expiresAt: expiresIn(-1),
  }),
  view('this-device', 'this device into profile mode', 'ThisDeviceView', thisDevice),
  view('this-device-no-pin', 'this device, a PIN first', 'ThisDeviceView', {
    ...thisDevice,
    pinSet: false,
  }),
  view('picker', 'who’s using this device', 'PickerView', picker),
  view('picker-tablet', 'who’s using this device, tablet', 'PickerView', picker, 'tablet'),
  view('gate', 'the gate', 'PickerView', {
    ...picker,
    gate: { ...pin, pin: '27', state: 'ready' },
  }),
  view('gate-wrong', 'the gate, a wrong PIN', 'PickerView', {
    ...picker,
    gate: { ...pin, pin: '', state: 'wrong', triesLeft: 2 },
  }),
  view('gate-locked', 'the gate, locked', 'PickerView', {
    ...picker,
    gate: { ...pin, pin: '', state: 'locked', seconds: gate.waitSeconds },
  }),
  view('gate-choices', 'the gate on a paired device', 'GateChoicesView', choices),
  view('gate-choices-remove', 'remove this device, asking first', 'GateChoicesView', {
    ...choices,
    confirm: { onConfirm: tap, onCancel: tap },
  }),
  view('set-pin', 'set a PIN', 'SetPinView', { ...setPin, step: 'enter', pin: '19' }),
  view('set-pin-mismatch', 'set a PIN, the two differ', 'SetPinView', {
    ...setPin,
    step: 'confirm',
    pin: '',
    mismatch: true,
  }),
  view('change-pin-sign-in', 'change the PIN, sign in first', 'SetPinView', {
    ...setPin,
    step: 'sign-in',
    changing: true,
    pin: '',
  }),
];

export const devicesFlows: Flow[] = [
  {
    key: 'devices-pair',
    title: 'Set up a device with a code',
    steps: [
      { scene: 'devices-this-device', caption: 'A member picks who may use a device.' },
      { scene: 'devices-show-code', caption: 'Their device shows a code with its countdown.' },
      { scene: 'devices-welcome', caption: 'The other device isn’t set up: enter a code.' },
      { scene: 'devices-enter-code', caption: 'It enters the code and names itself.' },
      { scene: 'devices-picker', caption: 'Now it shows the picker: no passwords.' },
    ],
  },
  {
    key: 'devices-this-device',
    title: 'Turn this device into profile mode',
    steps: [
      { scene: 'devices-this-device-no-pin', caption: 'Profile mode needs a PIN first.' },
      { scene: 'devices-set-pin', caption: 'The member chooses a PIN…' },
      { scene: 'devices-set-pin-mismatch', caption: '…and enters it again.' },
      { scene: 'devices-this-device', caption: 'Then picks who may use this device.' },
      { scene: 'devices-picker', caption: 'The device opens on the picker.' },
    ],
  },
  {
    key: 'devices-gate',
    title: 'Leave profile mode through the gate',
    steps: [
      { scene: 'devices-gate', caption: 'The gate’s button opens the PIN pad.' },
      { scene: 'devices-gate-wrong', caption: 'A wrong PIN is a gentle note with the tries left.' },
      { scene: 'devices-gate-locked', caption: 'Too many tries: the keys wait, counting down.' },
      {
        scene: 'devices-gate-choices',
        caption: 'On a paired device the gate offers sign-in or removing the device.',
      },
      { scene: 'devices-gate-choices-remove', caption: 'Removing asks first.' },
    ],
  },
];
