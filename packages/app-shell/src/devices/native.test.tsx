import { themes } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import { cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import * as SecureStore from 'expo-secure-store';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useShell } from '../context.ts';
import { createAppShell } from '../shell.tsx';
import { configureThemes } from '../themes.ts';
import { SetUpDeviceScreen } from './SetUpDevice.tsx';
import { fakeServer, TOKEN } from './testing.ts';

/** A native app: the session is a bearer token in the secure store, and so is the grant. */
vi.mock('react-native', async (load) => {
  const rn = await load<typeof import('react-native')>();
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } };
});
vi.mock('react-native-unistyles', async (load) => {
  const u = await load<typeof import('react-native-unistyles')>();
  return { ...u, UnistylesRuntime: { ...u.UnistylesRuntime, statusBar: { setStyle: vi.fn() } } };
});

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const DEVICES = {
  pairing: { digits: 6, minutes: 10 },
  gate: { digits: 4, tries: 3, waitSeconds: 30 },
};

function App() {
  const { mode } = useShell();
  const [setUp, setSetUp] = useState(false);
  if (mode === 'profile') return <Text>Profile app</Text>;
  if (setUp) return <SetUpDeviceScreen onBack={() => setSetUp(false)} />;
  return <Button onPress={() => setSetUp(true)}>Open device setup</Button>;
}

function start(server: ReturnType<typeof fakeServer>) {
  const shell = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: server.fetch },
    product: { name: 'test', locales: ['en'] },
    devices: DEVICES,
  });
  render(
    <shell.AppShell>
      <App />
    </shell.AppShell>,
  );
  return shell;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(async () => {
  cleanup();
  await SecureStore.deleteItemAsync('test.session');
  await SecureStore.deleteItemAsync('test.device');
});

describe('a native app in profile mode', () => {
  it('never sends the member’s bearer token, across a restart, until the gate returns to it', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    await SecureStore.setItemAsync('test.session', TOKEN);
    const before = start(server);
    await press('Open device setup');
    fireEvent.click(await screen.findByRole('switch', { name: 'Tomás' }));
    fireEvent.change(screen.getByLabelText('Name for this device'), { target: { value: 'Phone' } });
    const from = server.calls.length;
    fireEvent.click(button('Use for profiles'));
    await press('Tomás');
    await screen.findByText('Profile app');
    // The member's own calls carried the token; since the grant, none has.
    expect(server.calls[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    const since = server.calls.slice(from + 1);
    expect(since.map((c) => c.key)).toContain('GET /v1/device');
    for (const call of since) {
      expect(call.headers.authorization).toBeUndefined();
      expect(call.headers['x-ape-device']).toBe('grant-secret-1');
    }
    // The grant is in the secure store, beside the member's token, which stays unused.
    expect(JSON.parse((await SecureStore.getItemAsync('test.device')) ?? '{}')).toMatchObject({
      kind: 'grant',
      own: true,
    });
    expect(await SecureStore.getItemAsync('test.session')).toBe(TOKEN);

    cleanup();
    const restart = server.calls.length;
    start(server);
    await press(/Members/);
    for (const digit of '2468') fireEvent.click(button(digit));
    await screen.findByRole('button', { name: 'Open device setup' });
    const after = server.calls.slice(restart);
    const leave = after.findIndex((c) => c.key === 'POST /v1/device/leave');
    expect(after.slice(0, leave + 1).some((c) => c.headers.authorization)).toBe(false);
    // Out through the gate: the member's own session, as it was.
    const me = after.slice(leave + 1).find((c) => c.key === 'GET /v1/me');
    expect(me?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(await SecureStore.getItemAsync('test.device')).toBeNull();
    // The shell from before the restart still sends what it queued (its events, 5 seconds after
    // it opened) with the grant it held, as another tab of a browser would. Refused, since the
    // device is gone: the store says the gate left, so nothing ends the member's session.
    await before.api.request('POST', '/v1/events', { events: [] }).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await SecureStore.getItemAsync('test.device')).toBeNull();
    expect(await SecureStore.getItemAsync('test.session')).toBe(TOKEN);
  });

  it('removed while in profile mode: the stored token is dropped, never used to open the app', async () => {
    const server = fakeServer();
    server.state.session = true;
    await SecureStore.setItemAsync('test.session', TOKEN);
    const grant = { kind: 'grant', secret: 'gone', deviceId: 'd', accountId: 'a', own: true };
    await SecureStore.setItemAsync('test.device', JSON.stringify(grant));
    start(server);
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    // Sign-in shows as soon as the session is ended; the store is cleared just after.
    await vi.waitFor(async () => {
      expect(await SecureStore.getItemAsync('test.session')).toBeNull();
      expect(await SecureStore.getItemAsync('test.device')).toBeNull();
    }, 5000);
    expect(server.state.session).toBe(false);
    expect(screen.queryByRole('button', { name: 'Open device setup' })).toBeNull();
    // Only the sign-out carried the token, to end the session.
    const withToken = server.calls.filter((c) => c.headers.authorization);
    expect(withToken.map((c) => c.key)).toEqual(['POST /v1/auth/sign-out']);
  });
});
