import type { SignInMethod } from '@buffcore/config';
import type { Me } from '@buffcore/contracts/identity';
import type { Client } from '@buffcore/sdk';
import type { QueryClient } from '@buffcore/sdk/react';
import { type ComponentType, createContext, useContext } from 'react';
import type { DeviceProfile } from './devices/mode.ts';
import type { TokenStore } from './storage.ts';
import type { Mode, ThemeChoice } from './themes.ts';

export type Platform = 'web' | 'ios' | 'android';

/** What the shell gives the app: the API client, events, the signed-in person, sign-out. */
export interface Shell {
  api: Client;
  /** Record a typed event (IDs, enums, numbers and booleans only; never free text). */
  track: (name: string, props?: Record<string, string | number | boolean>) => void;
  /** Sign the member out. In profile mode it never touches the member: back to the picker. */
  signOut: () => Promise<void>;
  /**
   * `member`: a signed-in member's app (`useMe()`). `profile`: a device in profile mode, acting as
   * the profile picked (`useProfile()`); every call carries the device's grant, never the member's
   * session.
   */
  mode: 'member' | 'profile';
  /** In profile mode: back to the picker (who's using this device), where the gate is. */
  switchProfile: () => void;
  platform: Platform;
  dev: boolean;
  /** The embedded preview in the admin console: only reads, no events or error reports. */
  preview: boolean;
  /** The languages offered: the product's, plus the pseudo-locales in development. */
  locales: readonly string[];
  /** The product's own languages (where a person's choice is saved). */
  productLocales: readonly string[];
  /** How people may sign in here (the product's `signIn.methods`). */
  signInMethods: readonly SignInMethod[];
  queryClient: QueryClient;
  tokens: TokenStore;
  /** The product's name: on a phone, its own link's scheme (`<name>://`). */
  productName: string;
  /** The product's first screen after sign-up (`AppShellConfig.welcome`), if it gives one. */
  welcome?: ComponentType<WelcomeProps>;
}

/** What the product's first screen after sign-up gets: the person's name, and the way into the app. */
export interface WelcomeProps {
  name: string;
  onDone: () => void;
}

export interface Display {
  mode: Mode;
  setMode: (mode: Mode) => void;
  /** The modes the theme in use offers (a product may add its own, e.g. warm reading). */
  modes: readonly string[];
  /** The theme in use (the product's, unless switched in development). */
  theme: string;
  setTheme: (key: string) => void;
  themes: readonly ThemeChoice[];
}

export const ShellContext = createContext<Shell | null>(null);
export const DisplayContext = createContext<Display | null>(null);
export const MeContext = createContext<Me | null>(null);
export const ProfileContext = createContext<DeviceProfile | null>(null);

function need<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`${what} is only available inside <AppShell>.`);
  return value;
}

/** The API client, `track`, and `signOut`, inside `<AppShell>`. */
export const useShell = () => need(useContext(ShellContext), 'useShell');

/**
 * The signed-in person (screens inside `<AppShell>` only render once someone is signed in). In
 * a preview, `preview` names the content set it shows and the test profile it acts for. Member
 * mode only: in profile mode nobody is signed in, so read `useProfile()`.
 */
export function useMe(): Me {
  const me = useContext(MeContext);
  const profile = useContext(ProfileContext);
  if (!me && profile) throw new Error('useMe is for members: in profile mode, read useProfile().');
  return need(me, 'useMe');
}

/**
 * In profile mode, the profile picked on this device (`id`, `displayName`, `locale`); in member
 * mode, null. The product's app shows only once one is picked.
 */
export const useProfile = (): DeviceProfile | null => useContext(ProfileContext);

/** The display mode and (in development) the theme. */
export const useDisplay = () => need(useContext(DisplayContext), 'useDisplay');
