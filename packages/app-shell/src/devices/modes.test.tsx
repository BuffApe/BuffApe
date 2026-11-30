import { route } from '@buffcore/contracts';
import { useRoute } from '@buffcore/sdk/react';
import { themes } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useMe, useProfile, useShell } from '../context.ts';
import { SettingsScreen } from '../Settings.tsx';
import { createAppShell } from '../shell.tsx';
import { configureThemes } from '../themes.ts';
import { SetUpDeviceScreen } from './SetUpDevice.tsx';
import { ACCOUNT, type Call, deviceCalls, fakeServer, MILA, TOMAS } from './testing.ts';

/** A product route both a member and a profile on a device may read. */
const listNotes = route({
  method: 'GET',
  path: '/v1/notes',
  response: z.object({ items: z.array(z.string()) }),
  actors: ['device', 'profile'],
  name: 'list_notes',
});

const DEVICES = {
  pairing: { digits: 6, minutes: 10 },
  gate: { digits: 4, tries: 3, waitSeconds: 30 },
};
const KEY = 'test.device';
let memberRenders = 0;
/** Every note a profile on the device was ever shown, render by render. */
const profileSaw: string[] = [];

function Notes() {
  const { api, mode } = useShell();
  const notes = useRoute(api, listNotes, {});
  if (mode === 'profile') profileSaw.push(...(notes.data?.items ?? []));
  return (
    <>
      <Text>{notes.data ? notes.data.items.join(', ') : 'reading notes'}</Text>
      <Button onPress={() => void notes.refetch()}>Refresh</Button>
    </>
  );
}

function MemberApp() {
  memberRenders += 1;
  const me = useMe();
  const [setUp, setSetUp] = useState(false);
  if (setUp) return <SetUpDeviceScreen onBack={() => setSetUp(false)} />;
  return (
    <>
      <Text>Member app for {me.user.name}</Text>
      <Notes />
      <Button onPress={() => setSetUp(true)}>Open device setup</Button>
    </>
  );
}

function ProfileApp() {
  const { signOut, switchProfile, mode } = useShell();
  const profile = useProfile();
  const [settings, setSettings] = useState(false);
  if (settings) return <SettingsScreen onBack={() => setSettings(false)} />;
  return (
    <>
      <Text>
        Hello {profile?.displayName} in {mode} mode
      </Text>
      <Notes />
      <Button onPress={() => setSettings(true)}>Settings</Button>
      <Button onPress={switchProfile}>Not me</Button>
      <Button onPress={() => void signOut()}>Sign out</Button>
    </>
  );
}

function App() {
  return useShell().mode === 'profile' ? <ProfileApp /> : <MemberApp />;
}

function start(server: ReturnType<typeof fakeServer>) {
  const shell = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: server.fetch },
    product: { name: 'test', locales: ['en', 'es'] },
    devices: DEVICES,
  });
  render(
    <shell.AppShell>
      <App />
    </shell.AppShell>,
  );
  return shell;
}

/** A device already in profile mode, as a restart finds it. */
function stored(server: ReturnType<typeof fakeServer>, own: boolean, onServer = true) {
  const secret = 'grant-stored';
  const deviceId = '01928c6e-0000-7000-8000-0000000d0999';
  if (onServer) server.state.devices.set(secret, { id: deviceId, profileIds: [MILA.id, TOMAS.id] });
  localStorage.setItem(
    KEY,
    JSON.stringify({ kind: 'grant', secret, deviceId, accountId: ACCOUNT, own }),
  );
  return secret;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const typePin = (pin: string) => {
  for (const digit of pin) fireEvent.click(button(digit));
};
/** The member's session went along: a cookie, or a bearer token. */
const asMember = (c: Call) => c.credentials !== 'omit' || c.headers.authorization !== undefined;
/** The picker, in whichever language the last profile read. */
const picker = () => screen.findByTestId('picker');

// Up to ten agents share the machine: generous waits.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => {
  memberRenders = 0;
  profileSaw.length = 0;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

describe('a device in profile mode', () => {
  it('a member turns this device into profile mode: no call after it carries the member', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    start(server);
    expect(await screen.findByText("the member's note")).toBeTruthy();
    await press('Open device setup');
    // Tomás reads English, as the member does: the same route, input and language.
    fireEvent.click(await screen.findByRole('switch', { name: 'Tomás' }));
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Kitchen tablet' },
    });
    const from = server.calls.length;
    fireEvent.click(button('Use for profiles'));
    await picker();
    expect(screen.queryByRole('button', { name: 'Mila' })).toBeNull();
    await press('Tomás');
    expect(await screen.findByText('Hello Tomás in profile mode')).toBeTruthy();
    expect(await screen.findByText(`${TOMAS.id}'s note`)).toBeTruthy();
    // What the member read never showed to the profile, not even for a moment: the cache was
    // emptied when the mode changed.
    expect(profileSaw).toEqual([`${TOMAS.id}'s note`]);
    // The grant's own call went as the member; every call since carries the grant and only it.
    const since = server.calls.slice(from + 1);
    expect(since.length).toBeGreaterThan(1);
    for (const call of since) {
      expect(call.headers['x-ape-device']).toBe('grant-secret-1');
      expect(asMember(call)).toBe(false);
    }
    expect(since.at(-1)?.headers['x-ape-profile']).toBe(TOMAS.id);
  });

  it('another tab of this browser goes into profile mode: this one follows, and back out', async () => {
    const server = fakeServer();
    server.state.session = true;
    start(server);
    await screen.findByText("the member's note");
    const secret = stored(server, true);
    const changed = (newValue: string | null) =>
      act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue })));
    changed(localStorage.getItem(KEY));
    await picker();
    const from = server.calls.length;
    await press('Tomás');
    await screen.findByText(`${TOMAS.id}'s note`);
    const since = server.calls.slice(from);
    expect(since.every((c) => c.headers['x-ape-device'] === secret && !asMember(c))).toBe(true);
    localStorage.removeItem(KEY);
    changed(null);
    expect(await screen.findByText('Member app for Mia Member')).toBeTruthy();
  });

  it('another tab left through the gate first: a late refusal here follows it, never ending the member', async () => {
    const server = fakeServer();
    server.state.session = true;
    const secret = stored(server, true);
    start(server);
    await picker();
    // The other tab's leave: the server removed the device and that tab cleared the store, but
    // this one hasn't heard yet (no storage event so far), so its next call meets device_unknown.
    server.state.devices.delete(secret);
    localStorage.removeItem(KEY);
    await press('Tomás');
    expect(await screen.findByText('Member app for Mia Member')).toBeTruthy();
    expect(server.state.session).toBe(true);
    expect(server.calls.some((c) => c.key === 'POST /v1/auth/sign-out')).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('pairs with a code, and profile mode survives a restart', async () => {
    const server = fakeServer();
    start(server);
    await press(/Enter a code/);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '111111' } });
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Tablet' },
    });
    fireEvent.click(button('Set up this device'));
    expect(await screen.findByText(/That code didn't work/)).toBeTruthy();
    // It stays in its field, to be corrected.
    expect((screen.getByLabelText('Code') as HTMLInputElement).value).toBe('111111');
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '482917' } });
    fireEvent.click(button('Set up this device'));
    await picker();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toMatchObject({
      kind: 'grant',
      own: false,
    });

    cleanup();
    const before = server.calls.length;
    start(server);
    await picker();
    await press('Tomás');
    expect(await screen.findByText(`${TOMAS.id}'s note`)).toBeTruthy();
    const after = server.calls.slice(before);
    expect(after.map((c) => c.key)).not.toContain('GET /v1/me');
    expect(deviceCalls(after)).toHaveLength(after.length);
    expect(after.some(asMember)).toBe(false);
  });

  it('pairing says when too many tries came from here, or the server is out of reach', async () => {
    const server = fakeServer();
    const real = server.fetch;
    let limited = true;
    const fetch = (async (url: string, init: RequestInit) =>
      limited && url.endsWith('/v1/devices/pair')
        ? new Response(JSON.stringify({ code: 'rate_limited' }), { status: 429 })
        : real(url, init)) as typeof globalThis.fetch;
    const shell = createAppShell({
      api: { baseUrl: 'http://api.test', fetch },
      product: { name: 'test', locales: ['en'] },
      devices: DEVICES,
    });
    render(
      <shell.AppShell>
        <App />
      </shell.AppShell>,
    );
    await press(/Enter a code/);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '482917' } });
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Tablet' },
    });
    fireEvent.click(button('Set up this device'));
    expect(await screen.findByText(/Too many tries from here/)).toBeTruthy();
    limited = false;
    server.state.down = true;
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '482917' } });
    fireEvent.click(button('Set up this device'));
    expect(await screen.findByText(/We can't reach the server/)).toBeTruthy();
    await press('Back');
    expect(await screen.findByText("This device isn't set up yet")).toBeTruthy();
  });
});

describe('the gate', () => {
  it('on the member’s own device, the right PIN returns to the member’s session', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    stored(server, true);
    start(server);
    await picker();
    await press(/Members/);
    typePin('1357');
    expect((await screen.findByRole('alert')).textContent).toContain('2 more tries');
    typePin('2468');
    expect(await screen.findByText('Member app for Mia Member')).toBeTruthy();
    const leave = server.calls.find((c) => c.key === 'POST /v1/device/leave' && c.body);
    expect(leave?.headers['x-ape-device']).toBe('grant-stored');
    // The member's session was there all along; the gate made none.
    expect(server.calls.some((c) => c.key.startsWith('POST /v1/auth/'))).toBe(false);
    const me = server.calls.find((c) => c.key === 'GET /v1/me');
    expect(me?.credentials).toBe('include');
    expect(me?.headers['x-ape-device']).toBeUndefined();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(server.state.devices.size).toBe(0);
  });

  it('on a paired device, opens on sign-in or removing it, and signs nobody in', async () => {
    const server = fakeServer();
    server.state.pin = '2468';
    stored(server, false);
    start(server);
    await picker();
    await press(/Members/);
    typePin('2468');
    expect(await screen.findByText('Profile mode is closed')).toBeTruthy();
    expect(server.calls.at(-1)?.key).toBe('POST /v1/device/gate');
    await press('Back to profiles');
    await picker();
    await press(/Members/);
    typePin('2468');
    await press(/Remove this device/);
    expect(await screen.findByText('Remove this device?')).toBeTruthy();
    await press('Keep it');
    expect(server.state.devices.size).toBe(1);
    await press(/Remove this device/);
    await press('Remove');
    expect(await screen.findByText("This device isn't set up yet")).toBeTruthy();
    expect(server.state.devices.size).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(server.state.session).toBe(false);
    expect(server.calls.some((c) => c.key.startsWith('POST /v1/auth/'))).toBe(false);
  });

  it('on a paired device, “Sign in” leaves profile mode and asks to sign in', async () => {
    const server = fakeServer();
    server.state.pin = '2468';
    stored(server, false);
    start(server);
    await picker();
    await press(/Members/);
    typePin('2468');
    await press(/^Sign in/);
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(server.state.devices.size).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    // Back from sign-in is the welcome screen: the device isn't set up any more.
    await press('Back');
    expect(await screen.findByText("This device isn't set up yet")).toBeTruthy();
  });

  it('locks after the product’s tries, keys off and counting down from 0:30, then opens again', async () => {
    // The countdown's clock only: React and the queries keep real timers.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const server = fakeServer();
    server.state.pin = '2468';
    stored(server, false);
    start(server);
    await picker();
    await press(/Members/);
    typePin('1111');
    await screen.findByText(/2 more tries/);
    typePin('1112');
    await screen.findByText(/1 more try/);
    typePin('1113');
    expect(await screen.findByText('Too many tries. Try again in 0:30.')).toBeTruthy();
    expect(button('2').getAttribute('aria-disabled')).toBe('true');
    const sent = server.calls.length;
    typePin('2468');
    expect(server.calls.length).toBe(sent);
    server.state.locked = false;
    server.state.wrong = 0;
    await act(async () => void vi.advanceTimersByTime(30_000));
    await waitFor(() => expect(button('2').getAttribute('aria-disabled')).not.toBe('true'));
    typePin('2468');
    expect(await screen.findByText('Profile mode is closed')).toBeTruthy();
  });
});

describe('a device that was removed', () => {
  it('a paired device goes back to welcome and forgets its grant', async () => {
    const server = fakeServer();
    stored(server, false, false);
    start(server);
    expect(await screen.findByText("This device isn't set up yet")).toBeTruthy();
    expect(localStorage.getItem(KEY)).toBeNull();
    await press(/^Sign in/);
    await screen.findByLabelText('Email');
    // After the refusal, nothing carries the old grant.
    const first = server.calls.findIndex((c) => c.key === 'GET /v1/device');
    expect(deviceCalls(server.calls.slice(first + 1))).toEqual([]);
  });

  it('removed while a profile uses it: back to welcome at its next call', async () => {
    const server = fakeServer();
    const secret = stored(server, false);
    start(server);
    await picker();
    await press('Tomás');
    await screen.findByText(`${TOMAS.id}'s note`);
    server.state.devices.delete(secret);
    await press('Refresh');
    expect(await screen.findByText("This device isn't set up yet")).toBeTruthy();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('the member’s own phone never falls back to the session stored on it', async () => {
    const server = fakeServer();
    server.state.session = true;
    stored(server, true, false);
    start(server);
    // Sign-in afresh, not the member's app, though the member's cookie was still good.
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(memberRenders).toBe(0);
    expect(server.state.session).toBe(false);
    const signOut = server.calls.find((c) => c.key === 'POST /v1/auth/sign-out');
    expect(signOut?.headers['x-ape-device']).toBeUndefined();
    expect(localStorage.getItem(KEY)).toBeNull();
    // The refusal came first; no sign-in call ever carried the grant.
    const auth = server.calls.filter((c) => c.key.startsWith('POST /v1/auth/'));
    expect(deviceCalls(auth)).toEqual([]);
  });

  it('a session that won’t end keeps the app closed, across a restart, until it does', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.stubborn = true;
    stored(server, true, false);
    start(server);
    expect(await screen.findByText(/We can't reach the server/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ kind: 'end-session' });
    cleanup();
    start(server);
    expect(await screen.findByText(/We can't reach the server/)).toBeTruthy();
    server.state.stubborn = false;
    await press('Try again');
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(memberRenders).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe('a profile on the device', () => {
  it('taken off the device, or missing a consent, goes back to the picker', async () => {
    const server = fakeServer();
    const secret = stored(server, false);
    start(server);
    await picker();
    await press('Mila');
    await screen.findByText(`${MILA.id}'s note`);
    // The app speaks the language of the profile picked: Mila reads Spanish.
    expect(document.documentElement.lang).toBe('es');
    server.state.devices.set(secret, { id: 'd', profileIds: [TOMAS.id] });
    await press('Refresh');
    await picker();
    expect(screen.queryByRole('button', { name: 'Mila' })).toBeNull();
    await press('Tomás');
    await screen.findByText(`${TOMAS.id}'s note`);
    server.state.consentMissing.add(TOMAS.id);
    await press('Refresh');
    await picker();
  });

  it('paused, says so and who can turn it back on; another profile works, then it again', async () => {
    const server = fakeServer();
    stored(server, false);
    start(server);
    await picker();
    await press('Tomás');
    await screen.findByText(`${TOMAS.id}'s note`);
    server.state.paused.add(TOMAS.id);
    await press('Refresh');
    expect(await screen.findByText('Tomás is paused for now')).toBeTruthy();
    screen.getByText('Someone on your account paused this profile. Ask them to turn it back on.');
    expect(screen.queryByText(`${TOMAS.id}'s note`)).toBeNull();
    await press('Choose another profile');
    await press('Mila');
    await screen.findByText(`${MILA.id}'s note`);
    await press('Not me');
    // Resumed: the same profile works again.
    server.state.paused.delete(TOMAS.id);
    await press('Tomás');
    expect(await screen.findByText(`${TOMAS.id}'s note`)).toBeTruthy();
  });

  it('“Not me” and sign-out go back to the picker and never touch the member', async () => {
    const server = fakeServer();
    server.state.session = true;
    stored(server, true);
    start(server);
    await picker();
    await press('Mila');
    await press('Not me');
    await picker();
    await press('Tomás');
    await press('Sign out');
    await picker();
    expect(server.state.session).toBe(true);
    expect(server.calls.some((c) => c.key.startsWith('POST /v1/auth/'))).toBe(false);
    expect(server.calls.some(asMember)).toBe(false);
  });

  it('Settings is the profile’s own: its name, this device’s language, and sign-out to the picker', async () => {
    const server = fakeServer();
    server.state.session = true;
    stored(server, true);
    start(server);
    await picker();
    await press('Tomás');
    await press('Settings');
    expect(await screen.findByText('Signed in as Tomás')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Español/ }));
    expect(await screen.findByRole('heading', { name: 'Configuración' })).toBeTruthy();
    await press('Cerrar sesión');
    await picker();
    expect(server.state.session).toBe(true);
    expect(server.calls.some((c) => c.key.startsWith('PATCH /v1/me'))).toBe(false);
    expect(server.calls.some((c) => c.key.startsWith('GET /v1/me'))).toBe(false);
    expect(server.calls.some(asMember)).toBe(false);
  });
});
