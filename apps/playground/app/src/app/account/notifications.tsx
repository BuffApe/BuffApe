import { NotificationsScreen } from '@buffcore/app-shell';
import { type Href, router } from 'expo-router';
import { backTo } from '../../account/back.ts';

/** The in-app list; a message's link is a path in the app. What an AI client asked first comes first. */
export default function Notifications() {
  return (
    <NotificationsScreen
      icons={{ 'notes.ready': 'file-text', 'notifications.ask': 'shield-check' }}
      asks
      onLink={(link) => router.push(link as Href)}
      onSettings={() => router.push('/account/notification-settings')}
      onBack={backTo('/')}
    />
  );
}
