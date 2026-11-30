import { themes } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useShell } from '../context.ts';
import { createAppShell } from '../shell.tsx';
import { configureThemes } from '../themes.ts';
import { ChangePinScreen } from './PinFlow.tsx';
import { SetUpDeviceScreen } from './SetUpDevice.tsx';
import { fakeServer } from './testing.ts';

const DEVICES = {
  pairing: { digits: 6, minutes: 10 },
  gate: { digits: 4, tries: 3, waitSeconds: 30 },
};

function Screen({ change, onBack }: { change?: boolean; onBack: () => void }) {
  if (useShell().mode === 'profile') return <Text>Profile app</Text>;
  return change ? <ChangePinScreen onBack={onBack} /> : <SetUpDeviceScreen onBack={onBack} />;
}

function start(server: ReturnType<typeof fakeServer>, change = false) {
  const onBack = vi.fn();
  const shell = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: server.fetch },
    product: { name: 'test', locales: ['en'] },
    devices: DEVICES,
  });
  render(
    <shell.AppShell>
      <Screen change={change} onBack={onBack} />
    </shell.AppShell>,
  );
  return onBack;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const typePin = (pin: string) => {
  for (const digit of pin) fireEvent.click(button(digit));
};

// Up to ten agents share the machine: generous waits.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('setting up a device', () => {
  it('a PIN first, signing in again when the server asks; then this device into profile mode', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.staleSignIn = true;
    start(server);
    expect(await screen.findByText(/Set a PIN first/)).toBeTruthy();
    fireEvent.click(button('Set a PIN'));
    typePin('2468');
    fireEvent.click(button('Next'));
    typePin('1357');
    fireEvent.click(button('Save PIN'));
    expect(await screen.findByText("Those PINs don't match. Try again.")).toBeTruthy();
    typePin('2468');
    fireEvent.click(button('Save PIN'));
    // The server wants a recent sign-in: sign in again, and the PIN chosen is saved after it.
    await press('Sign in again');
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password' } });
    fireEvent.click(button('Sign in'));
    await screen.findByText('Who can use it');
    expect(server.state.pin).toBe('2468');
    expect(screen.queryByText(/Set a PIN first/)).toBeNull();
    const puts = server.calls.filter((c) => c.key.startsWith('PUT '));
    expect(puts.map((c) => c.body)).toEqual([{ pin: '2468' }, { pin: '2468' }]);

    fireEvent.click(screen.getByRole('switch', { name: 'Tomás' }));
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Tablet' },
    });
    fireEvent.click(button('Use for profiles'));
    expect(await screen.findByTestId('picker')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('test.device') ?? '{}')).toMatchObject({
      kind: 'grant',
      own: true,
    });
  });

  it('shows a code for another device, for the profiles chosen, and makes a new one', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    const onBack = start(server);
    fireEvent.click(await screen.findByRole('switch', { name: 'Mila' }));
    fireEvent.click(button('Set up another device'));
    expect(await screen.findByText('482 917')).toBeTruthy();
    screen.getByText('For Mila');
    const codes = () => server.calls.filter((c) => c.key.endsWith('/pairing-code'));
    expect(codes()[0]?.body).toEqual({ profileIds: [server.state.profiles[0]?.id] });
    fireEvent.click(button('Make a new code'));
    await vi.waitFor(() => expect(codes()).toHaveLength(2), 5000);
    fireEvent.click(button('Done'));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('a grant that can’t be stored is refused, and the device removed again', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    start(server);
    fireEvent.click(await screen.findByRole('switch', { name: 'Mila' }));
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Tablet' },
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    fireEvent.click(button('Use for profiles'));
    await vi.waitFor(
      () => expect(server.calls.at(-1)?.key).toMatch(/^DELETE \/v1\/devices\//),
      5000,
    );
    expect(server.state.devices.size).toBe(0);
    expect(screen.getByText('Who can use it')).toBeTruthy();
    expect(screen.queryByTestId('picker')).toBeNull();
  });

  it('says why, when a profile can’t use a device yet', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    const real = server.fetch;
    const refused = {
      code: 'consent_required',
      messageKey: 'devices.errors.consentRequired',
      message: 'Mila needs a consent first.',
    };
    const fetch = (async (url: string, init: RequestInit) =>
      init.method === 'POST' && url.endsWith('/devices')
        ? new Response(JSON.stringify(refused), { status: 403 })
        : real(url, init)) as typeof globalThis.fetch;
    const shell = createAppShell({
      api: { baseUrl: 'http://api.test', fetch },
      product: { name: 'test', locales: ['en'] },
      devices: DEVICES,
    });
    render(
      <shell.AppShell>
        <SetUpDeviceScreen onBack={vi.fn()} />
      </shell.AppShell>,
    );
    fireEvent.click(await screen.findByRole('switch', { name: 'Mila' }));
    fireEvent.change(screen.getByLabelText('Name for this device'), {
      target: { value: 'Tablet' },
    });
    fireEvent.click(button('Use for profiles'));
    expect(await screen.findByText('Mila needs a consent first.')).toBeTruthy();
    expect(localStorage.getItem('test.device')).toBeNull();
  });
});

describe('ChangePinScreen', () => {
  it('changes the PIN: enter, again, saved; back from the second step starts over', async () => {
    const server = fakeServer();
    server.state.session = true;
    server.state.pin = '2468';
    const onBack = start(server, true);
    expect(await screen.findByRole('heading', { name: 'Change the PIN' })).toBeTruthy();
    typePin('1111');
    fireEvent.click(button('Next'));
    fireEvent.click(button('Back'));
    expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
    typePin('1357');
    fireEvent.click(button('Next'));
    typePin('1357');
    fireEvent.click(button('Save PIN'));
    await vi.waitFor(() => expect(onBack).toHaveBeenCalledOnce(), 5000);
    expect(server.state.pin).toBe('1357');
  });

  it('says so when the server can’t be reached', async () => {
    const server = fakeServer();
    server.state.session = true;
    start(server, true);
    await screen.findByRole('heading', { name: 'Change the PIN' });
    typePin('1357');
    fireEvent.click(button('Next'));
    typePin('1357');
    server.state.down = true;
    fireEvent.click(button('Save PIN'));
    expect(await screen.findByText(/We can't reach the server/)).toBeTruthy();
  });
});
