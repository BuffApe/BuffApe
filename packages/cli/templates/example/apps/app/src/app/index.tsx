import { useMe } from '@buffcore/app-shell';
import { router } from 'expo-router';
import { HomeView } from '../screens/HomeView.tsx';

/** Home: its view, with the signed-in member's name; settings and tasks open their pages. */
export default function Home() {
  const me = useMe();
  return (
    <HomeView
      name={me.user.name}
      onSettings={() => router.push('/settings')}
      onTasks={() => router.push('/tasks')}
    />
  );
}
