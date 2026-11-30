import { Stack, usePathname } from 'expo-router';
import { AppShell, PrototypeFonts } from '../shell.ts';

export default function Layout() {
  const pathname = usePathname();
  const stack = <Stack screenOptions={{ headerShown: false }} />;
  // Development: a prototype scene shows one view alone, and /prototype the prototype's app; both
  // sit outside the shell (no sign-in, no API).
  if (__DEV__ && (pathname === '/_scene' || pathname === '/prototype'))
    return <PrototypeFonts>{stack}</PrototypeFonts>;
  return <AppShell>{stack}</AppShell>;
}
