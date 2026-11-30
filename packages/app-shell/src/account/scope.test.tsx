import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createAppShell, useAccountId, useAccountSwitch, useCan } from '../index.ts';
import { configureThemes } from '../themes.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  vi.unstubAllGlobals();
});

async function accountApi() {
  // Load the API with Node, using the same byte arrays as Node's TextEncoder.
  const bytes = Object.getPrototypeOf(Buffer.prototype).constructor;
  vi.stubGlobal('Uint8Array', bytes);
  const { tsImport } = await import('tsx/esm/api');
  const fixture = pathToFileURL(resolve('test/account-api.ts')).href;
  const { startAccountApi } = (await tsImport(
    fixture,
    import.meta.url,
  )) as typeof import('../../test/account-api.ts');
  return startAccountApi();
}

it('reads /v1/me again on account switches and matches the real route after a grant is revoked', async () => {
  const api = await accountApi();
  const { key, home, team } = api;
  const paused = Promise.withResolvers<void>();
  try {
    let pauseRead: Promise<void> | undefined;
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      await pauseRead;
      const result = await api.get(
        new URL(url).pathname,
        Object.fromEntries(new Headers(init.headers)),
      );
      return new Response(result.body, { status: result.statusCode });
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api', fetch: fetcher as typeof fetch },
      product: { name: 'rights-refresh', locales: ['en'] },
    });
    function Switch() {
      const { setAccountId } = useAccountSwitch();
      const accountId = useAccountId();
      const can = useCan();
      return (
        <>
          <span data-testid="active">{accountId}</span>
          <span data-testid="home">{String(can(key, { accountId: home }))}</span>
          <span data-testid="team">{String(can(key, { accountId: team }))}</span>
          <button type="button" onClick={() => setAccountId(team)}>
            Team
          </button>
          <button type="button" onClick={() => setAccountId(undefined)}>
            Default
          </button>
        </>
      );
    }
    render(
      <AppShell>
        <Switch />
      </AppShell>,
    );
    const homeResult = await api.addItem(home);
    const before = await api.addItem(team);
    expect(homeResult.statusCode, homeResult.body).toBe(200);
    expect(before.statusCode, before.body).toBe(200);
    expect((await screen.findByTestId('home')).textContent).toBe(
      String(homeResult.statusCode === 200),
    );
    expect(screen.getByTestId('team').textContent).toBe(String(before.statusCode === 200));

    await api.revokeTeamGrant();
    const after = await api.addItem(team);
    expect(after.statusCode, after.body).toBe(403);
    pauseRead = paused.promise;
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    expect(screen.getByTestId('active').textContent).toBe(team);
    expect(screen.getByTestId('team').textContent).toBe('false');
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    pauseRead = undefined;
    paused.resolve();
    await waitFor(() => expect(screen.getByTestId('home').textContent).toBe('true'));
    expect(screen.getByTestId('team').textContent).toBe(String(after.statusCode === 200));
    fireEvent.click(screen.getByRole('button', { name: 'Default' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('home').textContent).toBe('true'));
  } finally {
    paused.resolve();
    cleanup();
    await api.close();
  }
}, 120_000);

it('matches the folder route when the app names a part whose type cannot list parts', async () => {
  const api = await accountApi();
  const { folder, home, team } = api;
  try {
    const found = await api.inspectFolder(folder.id, true);
    const denied = await api.inspectFolder(folder.id, false);
    const missing = { ...folder, id: '01928c6e-0000-7000-8000-000000000006' };
    const absent = await api.inspectFolder(missing.id, true);
    expect(found.statusCode, found.body).toBe(200);
    expect(denied.statusCode, denied.body).toBe(403);
    expect(absent.statusCode, absent.body).toBe(403);
    const fetcher = vi.fn(async (url: string) => {
      const { pathname, search } = new URL(url);
      const result = await api.getAsOwner(pathname + search);
      return new Response(result.body, { status: result.statusCode });
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api', fetch: fetcher as typeof fetch },
      product: { name: 'folder-rights', locales: ['en'] },
    });
    function Folders() {
      const can = useCan();
      const key = 'queue.inspect_folder';
      return (
        <>
          <span data-testid="folder">{String(can(key, { accountId: home, part: folder }))}</span>
          <span data-testid="absent">{String(can(key, { accountId: home, part: missing }))}</span>
          <span data-testid="other">{String(can(key, { accountId: team, part: folder }))}</span>
        </>
      );
    }
    render(
      <AppShell>
        <Folders />
      </AppShell>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('folder').textContent).toBe(String(found.statusCode === 200)),
    );
    expect(screen.getByTestId('absent').textContent).toBe(String(absent.statusCode === 200));
    expect(screen.getByTestId('other').textContent).toBe('false');
    expect(
      fetcher.mock.calls.filter(([url]) => new URL(url).searchParams.get('partId') === folder.id),
    ).toHaveLength(1);
  } finally {
    cleanup();
    await api.close();
  }
}, 120_000);
