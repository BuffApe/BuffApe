import { themes } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAppShell } from './index.ts';
import { configureThemes } from './themes.ts';

/**
 * expo-font's `useFonts`: no fonts are ready at once; a map of fonts finishes when the test says
 * so, loaded or failed.
 */
const loading = vi.hoisted(() => ({
  settle: (_error: Error | null) => {},
  maps: [] as unknown[],
}));
vi.mock('expo-font', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useFonts: (map: object) => {
      const none = Object.keys(map).length === 0;
      const [result, setResult] = useState<[boolean, Error | null]>([none, null]);
      useEffect(() => {
        if (none) return;
        loading.maps.push(map);
        loading.settle = (error) => setResult(error ? [false, error] : [true, null]);
      }, [map, none]);
      return result;
    },
  };
});

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  loading.maps.length = 0;
  vi.useRealTimers();
});

const ME = {
  user: {
    id: '01928c6e-0000-7000-8000-000000000002',
    name: 'Mia Member',
    email: 'member@example.test',
    emailVerified: true,
    locale: 'en',
    twoFactorEnabled: false,
  },
  operator: null,
  accounts: [],
};

/** A fake API: signed in, recording every call. */
function signedInApi() {
  const calls: { key: string; body: unknown }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    calls.push({ key, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(key === 'GET /v1/me' ? ME : { ok: true }));
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

function renderApp(fonts?: Record<string, number>) {
  const api = signedInApi();
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: api.fetch },
    product: { name: 'test', locales: ['en'] },
    ...(fonts ? { fonts } : {}),
  });
  render(
    <AppShell>
      <Text>Inside the app</Text>
    </AppShell>,
  );
  return api;
}

/** Wait until the API has answered "who is here" and the shell has had time to react to it. */
async function signedIn(api: ReturnType<typeof signedInApi>) {
  await waitFor(() => expect(api.calls.map((c) => c.key)).toContain('GET /v1/me'));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

describe('fonts', () => {
  it('waits for the same font map on a prototype route without starting the API', () => {
    const fonts = { 'Test Sans': 1 };
    const api = signedInApi();
    const { PrototypeFonts } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
      fonts,
    });
    render(
      <PrototypeFonts>
        <p>Scene</p>
      </PrototypeFonts>,
    );
    expect(loading.maps).toEqual([fonts]);
    expect(screen.queryByText('Scene')).toBeNull();
    act(() => loading.settle(null));
    expect(screen.getByText('Scene')).toBeTruthy();
    expect(api.calls).toEqual([]);
  });

  it('shows a prototype scene within 15 seconds even if the font loader stays pending', () => {
    vi.useFakeTimers();
    const { PrototypeFonts } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: signedInApi().fetch },
      product: { name: 'test', locales: ['en'] },
      fonts: { 'Test Sans': 1 },
    });
    render(
      <PrototypeFonts>
        <p>Scene</p>
      </PrototypeFonts>,
    );
    act(() => vi.advanceTimersByTime(14_999));
    expect(screen.queryByText('Scene')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('Scene')).toBeTruthy();
  });

  it("loads the product's fonts, and shows the app only once they are ready", async () => {
    const fonts = { 'Test Sans': 1 };
    const api = renderApp(fonts);
    await signedIn(api);
    // Signed in, but the fonts are still loading: the loading state, not the app.
    expect(loading.maps).toEqual([fonts]);
    expect(screen.queryByText('Inside the app')).toBeNull();
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    loading.settle(null);
    expect(await screen.findByText('Inside the app')).toBeTruthy();
  });

  it('a font that fails to load does not block the app, and the error is reported', async () => {
    const api = renderApp({ 'Test Sans': 1 });
    await signedIn(api);
    expect(screen.queryByText('Inside the app')).toBeNull();
    loading.settle(new Error('Cannot load Test Sans'));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    await waitFor(() =>
      expect(api.calls.find((c) => c.key === 'POST /v1/errors')?.body).toMatchObject({
        message: 'Cannot load Test Sans',
        where: 'fonts',
      }),
    );
  });

  it('a product without fonts is not held up', async () => {
    renderApp();
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    expect(loading.maps).toEqual([]);
  });
});
