import { SettingsScreen } from '@buffcore/app-shell';
import { router } from 'expo-router';

export default function Settings() {
  return (
    <SettingsScreen onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
  );
}
