import { ClientsScreen } from '@buffcore/app-shell';
import { router } from 'expo-router';
import { backTo } from '../../account/back.ts';

/** The AI clients a member allowed (the user door), from Settings. */
export default function AiClients() {
  return <ClientsScreen onKeys={() => router.push('/account/keys')} onBack={backTo('/account')} />;
}
