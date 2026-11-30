import { SettingsScreen } from '@buffcore/app-shell';
import { usePush } from '@buffcore/app-shell/push';
import { router } from 'expo-router';

/**
 * Settings; signing out goes through push, so this phone stops getting the member's messages. The
 * user door is on: a row opens the member's AI clients and keys.
 */
export default function Settings() {
  const push = usePush();
  return (
    <SettingsScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      signOut={push.signOut}
      onAiClients={() => router.push('/account/ai-clients')}
    />
  );
}
