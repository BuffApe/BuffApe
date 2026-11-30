import {
  AuthorizationStatus,
  getInitialNotification,
  getMessaging,
  getToken,
  hasPermission,
  onNotificationOpenedApp,
  type RemoteMessage,
  requestPermission,
} from '@react-native-firebase/messaging';
import * as SecureStore from 'expo-secure-store';
import { PermissionsAndroid, Platform } from 'react-native';
import { appPath, FAKE_TOKEN_KEY, type Permission, type PushPlatform } from './types.ts';

/**
 * Push on phones: React Native Firebase, configured by the app's own `google-services.json` and
 * `GoogleService-Info.plist` (iOS reaches APNs through the key uploaded to Firebase). Android 13
 * and later ask for `POST_NOTIFICATIONS`; iOS asks through Firebase Messaging.
 */

async function androidPermission(ask: boolean): Promise<Permission> {
  if (Number(Platform.Version) < 33) return 'granted';
  const notifications = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await PermissionsAndroid.check(notifications)) return 'granted';
  if (!ask) return 'prompt';
  const answer = await PermissionsAndroid.request(notifications);
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  return answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'denied' : 'prompt';
}

async function permission(ask: boolean): Promise<Permission> {
  if (Platform.OS === 'android') return androidPermission(ask);
  const messaging = getMessaging();
  const status = ask ? await requestPermission(messaging) : await hasPermission(messaging);
  if (status === AuthorizationStatus.NOT_DETERMINED) return 'prompt';
  return status === AuthorizationStatus.DENIED ? 'denied' : 'granted';
}

async function fakeToken(): Promise<string> {
  const kept = await SecureStore.getItemAsync(FAKE_TOKEN_KEY);
  if (kept) return kept;
  const made = `fake-${crypto.randomUUID()}`;
  await SecureStore.setItemAsync(FAKE_TOKEN_KEY, made);
  return made;
}

/** The message that opened the app is read once per run, by the first listener. */
let initialRead = false;

function onOpen(listener: (link: string) => void): () => void {
  const open = (message: RemoteMessage | null) => {
    const link = appPath(message?.data?.link);
    if (link) listener(link);
  };
  try {
    const messaging = getMessaging();
    if (!initialRead) {
      initialRead = true;
      getInitialNotification(messaging).then(open, () => undefined);
    }
    return onNotificationOpenedApp(messaging, open);
  } catch {
    // Firebase isn't set up in this build (e.g. fake push in development): nothing to open.
    return () => undefined;
  }
}

export const platform: PushPlatform = {
  native: true,
  permission,
  token: () => getToken(getMessaging()),
  fakeToken,
  onOpen,
};
