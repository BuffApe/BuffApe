import { PrivacyScreen } from '@buffcore/app-shell';
import { backTo } from '../../account/back.ts';

/** `/account/privacy`, where the privacy emails link: a copy of the account's data, deletion. */
export default function Privacy() {
  return <PrivacyScreen onBack={backTo('/account')} />;
}
