// The user door's screens wired to their routes: AI clients listed and disconnected, a key made
// (shown once) and revoked, the consent page answered for the chosen account, the asks answered
// among the notifications, and the Settings row. Made-up data only.
import {
  approveMyAsk,
  createMyKey,
  declineMyAsk,
  listMyAiClients,
  listMyAsks,
  listMyKeys,
  revokeMyAiClient,
  revokeMyKey,
} from '@buffcore/contracts/connect';
import {
  getUnreadCount,
  listInAppNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@buffcore/contracts/notifications';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT, routeApi, showScreen } from '../../test/route-api.tsx';
import { shellCatalog } from '../catalog.ts';
import { SettingsView } from '../Settings.tsx';
import { configureThemes } from '../themes.ts';
import { ClientConsentScreen, ClientsScreen, KeysScreen, NotificationsScreen } from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const id = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const CLIENT = id(301);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** The sheet's own button: the sheet is drawn last. */
const last = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement;

describe('ClientsScreen', () => {
  it("lists the member's AI clients in their account, and disconnects one after asking", async () => {
    let items = [
      {
        id: CLIENT,
        name: 'Claude',
        accounts: ['A-1'],
        connectedAt: '2026-10-12T09:00:00.000Z',
        lastActedAt: null,
      },
    ];
    const api = routeApi([
      [listMyAiClients, () => ({ body: { items } })],
      [
        revokeMyAiClient,
        () => {
          items = [];
          return { body: { ok: true } };
        },
      ],
    ]);
    const onKeys = vi.fn();
    showScreen(api, <ClientsScreen onKeys={onKeys} onBack={vi.fn()} />);
    await screen.findByText('Claude');
    expect(api.called(listMyAiClients)[0]?.params).toEqual({ accountId: ACCOUNT });
    fireEvent.click(button('Disconnect'));
    fireEvent.click(last('Disconnect'));
    await screen.findByText(/No AI client is connected/);
    expect(api.called(revokeMyAiClient)[0]?.params).toEqual({
      accountId: ACCOUNT,
      clientId: CLIENT,
    });
    fireEvent.click(button(/API keys/));
    expect(onKeys).toHaveBeenCalledOnce();
  });
});

describe('KeysScreen', () => {
  const now = new Date('2026-10-30T00:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => vi.useRealTimers());

  it('makes a key shown once, then only its start, and revokes it after asking', async () => {
    const key = {
      id: id(401),
      name: 'Backup job',
      prefix: 'sk_mb_Zr81pQ',
      expiresAt: new Date(now.getTime() + 90 * 86_400_000).toISOString(),
      lastUsedAt: null,
    };
    let items: (typeof key)[] = [];
    const api = routeApi([
      [listMyKeys, () => ({ body: { items } })],
      [
        createMyKey,
        () => {
          items = [key];
          return { body: { key, secret: 'sk_mb_Zr81pQ4mK9tWc2LxN7vHb5dJs3YfGa8RuE6oTn1Zk' } };
        },
      ],
      [
        revokeMyKey,
        () => {
          items = [];
          return { body: { ok: true } };
        },
      ],
    ]);
    showScreen(api, <KeysScreen onBack={vi.fn()} />);
    await screen.findByText(/You have no API keys/);
    fireEvent.click(button('Make a key'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Backup job' } });
    fireEvent.click(last('Make key'));
    await screen.findByText('sk_mb_Zr81pQ4mK9tWc2LxN7vHb5dJs3YfGa8RuE6oTn1Zk');
    expect(api.called(createMyKey)[0]?.body).toEqual({ name: 'Backup job', expiresInDays: 90 });
    fireEvent.click(button('Done'));
    expect(screen.queryByText(/sk_mb_Zr81pQ4mK9/)).toBeNull();
    expect(await screen.findByText(/Expires /)).toBeTruthy();
    fireEvent.click(button('Revoke'));
    fireEvent.click(last('Revoke'));
    await screen.findByText(/You have no API keys/);
    expect(api.called(revokeMyKey)[0]?.params).toEqual({ accountId: ACCOUNT, keyId: key.id });
  });
});

describe('ClientConsentScreen', () => {
  it('names the client, answers for the account, and goes back where the answer says', async () => {
    const query = `client_id=${CLIENT}&redirect_uri=${encodeURIComponent('https://claude.ai/cb')}&sig=s`;
    const api = routeApi([], {
      'GET /v1/auth/oauth2/public-client': () =>
        new Response(JSON.stringify({ client_id: CLIENT, client_name: 'Claude' })),
      'POST /v1/auth/oauth2/consent': () =>
        new Response(JSON.stringify({ url: 'https://claude.ai/cb?code=abc' })),
    });
    const sent: unknown[] = [];
    const fetch = ((url: string, init: RequestInit) => {
      if (String(url).endsWith('/oauth2/consent')) sent.push(JSON.parse(String(init.body)));
      return api.fetch(url, init);
    }) as typeof globalThis.fetch;
    const onDone = vi.fn();
    showScreen({ fetch }, <ClientConsentScreen query={query} onDone={onDone} onBack={vi.fn()} />);
    await screen.findByText(/From Claude, at claude\.ai/);
    fireEvent.click(button('Allow'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('https://claude.ai/cb?code=abc'));
    expect(sent).toEqual([{ accept: true, oauth_query: query, account_id: ACCOUNT }]);
  });

  it('says so when the link names no client', async () => {
    const onBack = vi.fn();
    showScreen(routeApi([]), <ClientConsentScreen query="" onDone={vi.fn()} onBack={onBack} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Back' })).at(-1) as HTMLElement);
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe('NotificationsScreen with the user door', () => {
  it('shows what a client asked first above the messages, and approves or declines it', async () => {
    let asks = [
      {
        id: id(501),
        displayId: 'IN-1',
        action: 'notes.delete_note',
        title: 'Delete a note',
        by: 'Claude',
        via: 'mcp' as const,
        accountId: ACCOUNT,
        createdAt: '2026-10-30T11:56:00.000Z',
      },
      {
        id: id(502),
        displayId: 'IN-2',
        action: 'notes.delete_note',
        title: 'Delete a note',
        by: 'Nightly export',
        via: 'api-key' as const,
        accountId: ACCOUNT,
        createdAt: '2026-10-30T11:58:00.000Z',
      },
    ];
    const answered = (itemId: string | undefined) => {
      asks = asks.filter((a) => a.id !== itemId);
    };
    const api = routeApi([
      [listInAppNotifications, () => ({ body: { items: [], nextCursor: null } })],
      [getUnreadCount, () => ({ body: { count: 0 } })],
      [markNotificationRead, () => ({ body: { ok: true } })],
      [markAllNotificationsRead, () => ({ body: { ok: true } })],
      [listMyAsks, () => ({ body: { items: asks } })],
      [
        approveMyAsk,
        ({ params }) => {
          answered(params.itemId);
          return { body: { resolution: 'approved' } };
        },
      ],
      [
        declineMyAsk,
        ({ params }) => {
          answered(params.itemId);
          return { body: { resolution: 'rejected' } };
        },
      ],
    ]);
    showScreen(
      api,
      <NotificationsScreen asks onLink={vi.fn()} onSettings={vi.fn()} onBack={vi.fn()} />,
    );
    await screen.findByText('Claude asks first');
    screen.getByText('Nightly export asks first');
    expect(screen.getAllByText('It wants to: Delete a note')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByText('Claude asks first')).toBeNull());
    expect(api.called(approveMyAsk)[0]?.params).toEqual({ itemId: id(501) });
    fireEvent.click(button('Decline'));
    await waitFor(() => expect(screen.queryByText('Waiting for you')).toBeNull());
    expect(api.called(declineMyAsk)[0]?.params).toEqual({ itemId: id(502) });
  });

  it('reads no asks without the user door', async () => {
    const api = routeApi([
      [listInAppNotifications, () => ({ body: { items: [], nextCursor: null } })],
      [getUnreadCount, () => ({ body: { count: 0 } })],
    ]);
    showScreen(api, <NotificationsScreen onLink={vi.fn()} onSettings={vi.fn()} onBack={vi.fn()} />);
    await screen.findByText('Nothing here yet.');
    expect(api.calls.some((c) => c.route === listMyAsks)).toBe(false);
  });
});

describe('the Settings row', () => {
  const show = (onAiClients?: () => void) =>
    render(
      <I18nProvider translator={createI18n({ catalogs: [shellCatalog], locale: 'en' })}>
        <SettingsView
          languages={[{ id: 'en', label: 'English' }]}
          locale="en"
          onLocale={() => {}}
          mode="system"
          onMode={() => {}}
          email="ana@example.test"
          onSignOut={() => {}}
          {...(onAiClients ? { onAiClients } : {})}
        />
      </I18nProvider>,
    );

  it('opens AI clients and keys, only when the product gives the way', () => {
    const onAiClients = vi.fn();
    show(onAiClients);
    fireEvent.click(screen.getByRole('button', { name: /AI clients and keys/ }));
    expect(onAiClients).toHaveBeenCalledOnce();
    cleanup();
    show();
    expect(screen.queryByText('AI clients and keys')).toBeNull();
  });
});
