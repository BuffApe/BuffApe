import { ChangePinScreen } from '@buffcore/app-shell';
import { backTo } from '../../account/back.ts';

export default function Pin() {
  return <ChangePinScreen onBack={backTo('/account')} />;
}
