import { KeysScreen } from '@buffcore/app-shell';
import { backTo } from '../../account/back.ts';

/** The API keys a member made for their account (the user door). */
export default function Keys() {
  return <KeysScreen onBack={backTo('/account')} />;
}
