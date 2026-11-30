import { Push } from '@buffcore/app-shell/push';
import { router, Stack, usePathname } from 'expo-router';
import { AppShell, PrototypeFonts } from '../shell.ts';

export default function Layout() {
  const pathname = usePathname();
  const stack = <Stack screenOptions={{ headerShown: false }} />;
  // Development: a prototype scene or the prototype home shows outside the shell (no sign-in,
  // no API).
  if (__DEV__ && (pathname === '/_scene' || pathname === '/prototype'))
    return <PrototypeFonts>{stack}</PrototypeFonts>;
  return (
    // The waitlist is public: joining and the emailed status link need no sign-in.
    <AppShell open={pathname === '/waitlist'}>
      {/* The playground has `push` on: register this app's token, and open a tapped link. */}
      <Push onOpen={(link) => router.push(link as never)} />
      {stack}
    </AppShell>
  );
}
