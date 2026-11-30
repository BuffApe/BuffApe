import { DevicesScreen } from '@buffcore/app-shell';
import { router } from 'expo-router';
import { backTo } from '../../account/back.ts';

export default function Devices() {
  return (
    <DevicesScreen
      onAdd={() => router.push('/account/set-up-device')}
      onBack={backTo('/account')}
    />
  );
}
