import { ConsentScreen } from '@buffcore/app-shell';
import { useLocalSearchParams } from 'expo-router';
import { backTo } from '../../../account/back.ts';

/** The playground's family consent for one profile (its kind, `family`, is in `src/consent.ts`). */
export default function Consent() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  const back = backTo('/account');
  return <ConsentScreen kind="family" profileId={profileId} onDone={back} onBack={back} />;
}
