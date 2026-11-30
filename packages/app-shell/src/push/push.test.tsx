import { getPushSetup, registerPushToken, removePushToken } from '@buffcore/contracts/push';
import { createClient } from '@buffcore/sdk';
import { themes } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import { cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, routeApi, showScreen } from '../../test/route-api.tsx';
import { MeContext, type Shell, ShellContext } from '../context.ts';
import { configureThemes } from '../themes.ts';
import { Push, usePush } from './index.ts';
import type { Permission } from './types.ts';

const TOKEN_ID = '01928c6e-0000-7000-8000-0000000f0002';
const fake = vi.hoisted(() => ({
  permission: 'granted' as Permission,
  asked: [] as boolean[],
  open: null as ((link: string) => void) | null,
}));
vi.mock('./platform.ts', () => ({
  platform: {
    native: true,
    permission: async (ask: boolean) => {
      fake.asked.push(ask);
      return ask ? 'granted' : fake.permission;
    },
    token: async () => 'phone-fcm-token',
    fakeToken: async () => 'fake-token',
    onOpen: (listener: (link: string) => void) => {
      fake.open = listener;
      return () => {
        fake.open = null;
      };
    },
  },
}));

configure({ asyncUtilTimeout: 5000 });
beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => {
  fake.permission = 'granted';
  fake.asked = [];
});
afterEach(cleanup);

const SETUP = { kinds: ['fcm'], firebase: null, webPushKey: null, fake: false };
/** The fake API, with every call's method and path in order. */
function pushApi() {
  const api = routeApi(
    [
      [getPushSetup, () => ({ body: SETUP })],
      [registerPushToken, () => ({ body: { id: TOKEN_ID } })],
      [removePushToken, () => ({ body: { ok: true } })],
    ],
    { 'POST /v1/auth/sign-out': () => new Response('{}') },
  );
  const order: string[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    order.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`);
    return api.fetch(url, init);
  }) as unknown as typeof globalThis.fetch;
  return { ...api, fetch, order };
}

function Settings() {
  const push = usePush();
  return (
    <>
      <Text>{`push: ${push.state}`}</Text>
      <Button onPress={() => void push.turnOn()}>Turn on</Button>
      <Button onPress={() => void push.signOut()}>Sign out</Button>
    </>
  );
}

describe('push in the app shell', () => {
  it("registers a signed-in member's token on start, without asking", async () => {
    const api = pushApi();
    const onOpen = vi.fn();
    showScreen(
      api,
      <>
        <Push onOpen={onOpen} />
        <Settings />
      </>,
    );
    await screen.findByText('push: on');
    expect(fake.asked).toEqual([false]);
    expect(api.called(registerPushToken).map((c) => c.body)).toEqual([
      { kind: 'fcm', token: 'phone-fcm-token' },
    ]);
    // A tap opens the message's path through the product's handler.
    fake.open?.('/notes');
    expect(onOpen).toHaveBeenCalledWith('/notes');
  });

  it('asks only when the product turns push on', async () => {
    fake.permission = 'prompt';
    const api = pushApi();
    showScreen(
      api,
      <>
        <Push />
        <Settings />
      </>,
    );
    await screen.findByText('push: off');
    expect(api.called(registerPushToken)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await screen.findByText('push: on');
    expect(fake.asked).toEqual([false, true]);
  });

  it("removes the member's token before signing out", async () => {
    const api = pushApi();
    showScreen(
      api,
      <>
        <Push />
        <Settings />
      </>,
    );
    await screen.findByText('push: on');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await vi.waitFor(() => expect(api.order).toContain('POST /v1/auth/sign-out'), {
      timeout: 5000,
    });
    const removed = api.order.indexOf(`DELETE /v1/push/tokens/${TOKEN_ID}`);
    expect(removed).toBeGreaterThan(-1);
    expect(removed).toBeLessThan(api.order.indexOf('POST /v1/auth/sign-out'));
  });
});

describe('who a token is for', () => {
  /** The shell's context alone, in a given mode, as the device modes give it. */
  function inMode(api: ReturnType<typeof pushApi>, mode: Shell['mode'], preview = false) {
    const client = createClient({ baseUrl: 'http://api.test', fetch: api.fetch });
    const shell = { api: client, mode, preview, signOut: async () => undefined } as Shell;
    const me = mode === 'member' ? ME : null;
    return (
      <ShellContext.Provider value={shell}>
        <MeContext.Provider value={me}>
          <Push />
          <Settings />
        </MeContext.Provider>
      </ShellContext.Provider>
    );
  }

  it('registers again when the member turns this phone into a profile device', async () => {
    const api = pushApi();
    const { rerender } = render(inMode(api, 'member'));
    await screen.findByText('push: on');
    const shell = inMode(api, 'profile');
    rerender(shell);
    await vi.waitFor(() => expect(api.called(registerPushToken)).toHaveLength(2), {
      timeout: 5000,
    });
  });

  it('does nothing in the console preview', async () => {
    const api = pushApi();
    render(inMode(api, 'member', true));
    await screen.findByText('push: unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(api.order).toEqual([]);
  });
});
