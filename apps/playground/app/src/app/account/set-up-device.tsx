import { SetUpDeviceScreen } from '@buffcore/app-shell';
import { backTo } from '../../account/back.ts';

/** This device into profile mode (it opens on the picker), or a code for another device. */
export default function SetUpDevice() {
  return <SetUpDeviceScreen onBack={backTo('/account')} />;
}
