import { NotificationSettingsScreen } from '@buffcore/app-shell';
import { usePush } from '@buffcore/app-shell/push';
import { backTo } from '../../account/back.ts';

/** The playground has `push` on, so the screen shows push on this device. */
export default function NotificationSettings() {
  return <NotificationSettingsScreen onBack={backTo('/account')} push={usePush()} />;
}
