/**
 * Devices in profile mode, as views (props in, UI out): welcome, pairing, this-device setup, the
 * profile picker with its gate, the gate's choices on a paired device, and setting the PIN.
 * The shell wires them to the devices routes (IDENTITY_ACCESS.md).
 */
export { EnterCodeView, type EnterCodeViewProps } from './EnterCodeView.tsx';
export { GateChoicesView, type GateChoicesViewProps } from './GateChoicesView.tsx';
export { type GateProps, PickerView, type PickerViewProps } from './PickerView.tsx';
export { SetPinView, type SetPinViewProps } from './SetPinView.tsx';
export { ShowCodeView, type ShowCodeViewProps } from './ShowCodeView.tsx';
export { ThisDeviceView, type ThisDeviceViewProps } from './ThisDeviceView.tsx';
export { WelcomeView, type WelcomeViewProps } from './WelcomeView.tsx';
