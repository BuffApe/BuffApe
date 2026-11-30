import { Appearance } from 'react-native';

/** The device's light or dark setting. */
export const deviceMode = (): 'light' | 'dark' =>
  Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';

let defaultMode: 'light' | 'dark' | undefined;

/** Resolve the active mode at the provider. Capture the device default once per app launch. */
export function resolveThemeMode(mode: string, available: readonly string[]): string {
  if (mode !== 'system') return available.includes(mode) ? mode : 'light';
  defaultMode ??= deviceMode();
  return defaultMode;
}
