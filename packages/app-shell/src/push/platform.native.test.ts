import * as SecureStore from 'expo-secure-store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TOKEN_KEY } from './types.ts';

const rn = vi.hoisted(() => ({
  OS: 'android' as 'android' | 'ios',
  Version: 34 as number,
  granted: false,
  answer: 'granted',
  check: vi.fn(async () => rn.granted),
  request: vi.fn(async () => rn.answer),
}));
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return rn.OS;
    },
    get Version() {
      return rn.Version;
    },
  },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
    check: rn.check,
    request: rn.request,
  },
}));

type Message = { data?: Record<string, unknown> } | null;
const fb = vi.hoisted(() => ({
  status: 1,
  broken: false,
  initial: null as { data?: Record<string, unknown> } | null,
  opened: [] as ((message: { data?: Record<string, unknown> } | null) => void)[],
  hasPermission: vi.fn(async () => fb.status),
  requestPermission: vi.fn(async () => fb.status),
  getInitialNotification: vi.fn(async () => fb.initial),
}));
vi.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: () => {
    if (fb.broken) throw new Error("No Firebase App '[DEFAULT]' has been created");
    return { messaging: true };
  },
  getToken: async () => 'native-fcm-token',
  hasPermission: fb.hasPermission,
  requestPermission: fb.requestPermission,
  getInitialNotification: fb.getInitialNotification,
  onNotificationOpenedApp: (_m: unknown, listener: (message: Message) => void) => {
    fb.opened.push(listener);
    return () => fb.opened.splice(fb.opened.indexOf(listener), 1);
  },
}));

const { platform } = await import('./platform.native.ts');

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(rn, { OS: 'android', Version: 34, granted: false, answer: 'granted' });
  Object.assign(fb, { status: 1, broken: false });
});

describe('push on Android', () => {
  it('needs no permission before Android 13', async () => {
    rn.Version = 32;
    expect(await platform.permission(false)).toBe('granted');
    expect(rn.check).not.toHaveBeenCalled();
  });

  it('checks POST_NOTIFICATIONS without asking, and asks only when told to', async () => {
    expect(await platform.permission(false)).toBe('prompt');
    expect(rn.request).not.toHaveBeenCalled();
    expect(await platform.permission(true)).toBe('granted');
    expect(rn.request).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');
    rn.granted = true;
    expect(await platform.permission(false)).toBe('granted');
  });

  it('is blocked once the person says never again; a plain no may be asked again', async () => {
    rn.answer = 'never_ask_again';
    expect(await platform.permission(true)).toBe('denied');
    rn.answer = 'denied';
    expect(await platform.permission(true)).toBe('prompt');
  });
});

describe('push on iOS', () => {
  it('reads the permission without asking, and asks through Firebase Messaging when told to', async () => {
    rn.OS = 'ios';
    fb.status = -1;
    expect(await platform.permission(false)).toBe('prompt');
    expect(fb.requestPermission).not.toHaveBeenCalled();
    fb.status = 2;
    expect(await platform.permission(true)).toBe('granted');
    expect(fb.requestPermission).toHaveBeenCalledTimes(1);
    fb.status = 0;
    expect(await platform.permission(false)).toBe('denied');
  });
});

describe('push on phones', () => {
  it("gets Firebase's token, and keeps fake push's made-up token in the secure store", async () => {
    expect(platform.native).toBe(true);
    expect(await platform.token(null)).toBe('native-fcm-token');
    const fake = await platform.fakeToken();
    expect(fake).toMatch(/^fake-/);
    expect(await platform.fakeToken()).toBe(fake);
    expect(await SecureStore.getItemAsync(FAKE_TOKEN_KEY)).toBe(fake);
  });

  it("opens a tapped notification's path, and the one that opened the app once", async () => {
    fb.initial = { data: { link: '/notes' } };
    const first = vi.fn();
    const stop = platform.onOpen(first);
    await vi.waitFor(() => expect(first).toHaveBeenCalledWith('/notes'), { timeout: 5000 });
    const second = vi.fn();
    platform.onOpen(second);
    expect(fb.getInitialNotification).toHaveBeenCalledTimes(1);

    fb.opened[0]?.({ data: { link: '/notes/7' } });
    expect(first).toHaveBeenLastCalledWith('/notes/7');
    // Only paths in the app: never another site, and nothing without a link.
    for (const link of ['https://example.test/x', '//example.test/x', 7]) {
      fb.opened[0]?.({ data: { link } });
    }
    fb.opened[0]?.({});
    fb.opened[0]?.(null);
    expect(first).toHaveBeenCalledTimes(2);
    stop();
    expect(fb.opened).toHaveLength(1);
  });

  it('opens nothing in a build without Firebase (fake push)', () => {
    fb.broken = true;
    const listener = vi.fn();
    platform.onOpen(listener)();
    expect(listener).not.toHaveBeenCalled();
  });
});
