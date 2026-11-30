import { ConsentsScreen } from '@buffcore/app-shell';
import { backTo } from '../../account/back.ts';

export default function Consents() {
  return <ConsentsScreen onBack={backTo('/account')} />;
}
