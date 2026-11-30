// Admin › API keys wired to its routes (v0.6 S21), answers checked against the routes' schemas:
// each tab only with its feature on, operators by name (never an ID), this month's spend, making
// and revoking asked first, and a new secret shown once: gone when dismissed, never logged.
import {
  type ApiKey,
  createApiKey,
  createMcpClient,
  listApiKeys,
  listMcpClients,
  type McpClient,
  revokeApiKey,
} from '@buffcore/contracts/connect';
import { getGatewaySpend } from '@buffcore/contracts/gateway';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdmin } from '../../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../../test/helpers.tsx';
import { operators } from '../../../test/inbox.tsx';
import { answer, key } from '../../../test/queue.tsx';

const AT = '2026-10-13T14:30:00.000Z';
const LATER = '2027-01-11T14:30:00.000Z';
const uuid = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const GONE = uuid(255);
const SECRET = 'sk_api_madeUpSecretForThisTestOnly0123456789';
const CLIENT_SECRET = 'sk_ocs_madeUpClientSecretForThisTest0123';

const apiKey = (n: number, over: Partial<ApiKey> = {}): ApiKey => ({
  id: uuid(n),
  kind: 'api',
  name: 'Nightly export',
  prefix: 'sk_api_7Fq2',
  operatorId: owner.user.id,
  roles: ['owner'],
  status: 'active',
  createdAt: AT,
  expiresAt: LATER,
  lastUsedAt: null,
  revokedAt: null,
  ...over,
});
const old = apiKey(2, { name: 'Old script', operatorId: GONE, status: 'revoked', revokedAt: AT });
const gw = apiKey(3, { kind: 'gateway', name: 'Reading app', prefix: 'sk_gw_c4Lm', roles: [] });
const claude: McpClient = {
  id: uuid(20),
  name: 'Claude',
  audience: 'operators',
  redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  createdBy: GONE,
  createdAt: AT,
  grants: 1,
  revokedAt: null,
};

const all = ['ai', 'api-keys', 'ai-gateway', 'mcp-server'];

function start(handlers: Handlers, path: string, features = all) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }), ...operators, ...handlers });
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features },
    fetch: api.fetch,
  });
  render(<Admin />);
  return api;
}

const lists = (keys: ApiKey[], clients: McpClient[] = [claude]): Handlers => ({
  [key(listApiKeys)]: () => answer(listApiKeys, { items: keys }),
  [key(listMcpClients)]: () => answer(listMcpClients, { items: clients }),
  [key(getGatewaySpend)]: () => answer(getGatewaySpend, { spend: { [gw.id]: 3_418_200 } }),
});

const row = (name: string) => screen.getByText(name).closest('[role=row]') as HTMLElement;

afterEach(() => vi.restoreAllMocks());

describe('Admin › API keys', () => {
  it('shows each tab with its feature: operators by name, spend this month, clients by ID', async () => {
    start(lists([apiKey(1), old, gw]), '/admin/api-keys');
    await screen.findByText('Nightly export');
    expect(within(row('Nightly export')).getByText('Olivia Owner')).toBeTruthy();
    expect(within(row('Old script')).getByText('No longer an operator')).toBeTruthy();
    expect(screen.queryByText(GONE)).toBeNull();
    expect(screen.queryByText('Reading app')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Gateway keys' }));
    await screen.findByText('Reading app');
    expect(within(row('Reading app')).getByText('$3.42')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'MCP clients' }));
    await screen.findByText('Claude');
    expect(within(row('Claude')).getByText(claude.id)).toBeTruthy();
    expect(within(row('Claude')).getByText('No longer an operator')).toBeTruthy();
    expect(within(row('Claude')).getByText('Acting for 1 person')).toBeTruthy();
  });

  it('with only mcp-server on, shows the clients and reads no keys', async () => {
    const api = start(lists([apiKey(1)]), '/admin/api-keys', ['mcp-server']);
    await screen.findByText('Claude');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('button', { name: 'Register a client' })).toBeTruthy();
    expect(api.calls.some((c) => c.key === key(listApiKeys))).toBe(false);
    expect(api.calls.some((c) => c.key === key(getGatewaySpend))).toBe(false);
  });

  it('makes a key only after asking, and shows its secret once: gone when dismissed, never logged', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const keys = [apiKey(1)];
    const api = start(
      {
        ...lists(keys),
        [key(createApiKey)]: () => {
          const made = apiKey(5, { name: 'Weekly report', prefix: 'sk_api_madeU' });
          keys.unshift(made);
          return answer(createApiKey, { key: made, secret: SECRET });
        },
      },
      '/admin/api-keys',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New API key' }));
    const sheet = screen.getByRole('dialog', { name: 'New API key' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Weekly report' },
    });
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Owner' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));

    const made = () => api.calls.filter((c) => c.key === key(createApiKey));
    const ask = screen.getByRole('dialog', { name: 'Make the API key Weekly report?' });
    expect(made()).toHaveLength(0);
    fireEvent.click(within(ask).getByRole('button', { name: 'Make the key' }));
    expect(await screen.findByText(SECRET)).toBeTruthy();
    expect(made().map((c) => c.body)).toEqual([
      { kind: 'api', name: 'Weekly report', roles: ['owner'], expiresInDays: 90 },
    ]);
    await waitFor(() => expect(screen.getByText('sk_api_madeU…')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: "I've copied it" }));
    expect(screen.queryByText(SECRET)).toBeNull();
    // Nothing brings it back: not another tab, not a fresh read of the list.
    fireEvent.click(screen.getByRole('tab', { name: 'Gateway keys' }));
    fireEvent.click(screen.getByRole('tab', { name: 'API keys' }));
    await screen.findByText('Weekly report');
    expect(document.body.textContent).not.toContain(SECRET);
    for (const spy of logged) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
    }
  });

  it('registers a client after asking, its secret shown once with its client ID', async () => {
    const api = start(
      {
        ...lists([]),
        [key(createMcpClient)]: () =>
          answer(createMcpClient, {
            client: { ...claude, id: uuid(21), name: 'Claude Code', createdBy: owner.user.id },
            secret: CLIENT_SECRET,
          }),
      },
      '/admin/api-keys?tab=clients',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Register a client' }));
    const sheet = screen.getByRole('dialog', { name: 'Register a client' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: "Client's name" }), {
      target: { value: 'Claude Code' },
    });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Return addresses' }), {
      target: { value: ' http://localhost:33418/callback \n\nhttp://127.0.0.1:33418/callback' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByText(CLIENT_SECRET)).toBeTruthy();
    expect(screen.getByText(uuid(21))).toBeTruthy();
    expect(api.calls.find((c) => c.key === key(createMcpClient))?.body).toEqual({
      name: 'Claude Code',
      redirectUris: ['http://localhost:33418/callback', 'http://127.0.0.1:33418/callback'],
    });
  });

  it('keeps the draft when the question is cancelled, and shows a refusal in the question', async () => {
    const api = start(
      {
        ...lists([]),
        [key(createApiKey)]: () => ({
          status: 403,
          body: { code: 'forbidden', messageKey: 'core.errors.forbidden' },
        }),
      },
      '/admin/api-keys?tab=gateway',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New gateway key' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Reading app' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const sheet = screen.getByRole('dialog', { name: 'New gateway key' });
    expect((within(sheet).getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'Reading app',
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make the key' }));
    const ask = await screen.findByRole('dialog', { name: 'Make the gateway key Reading app?' });
    await waitFor(() =>
      expect(within(ask).getByText("You don't have access to this.")).toBeTruthy(),
    );
    expect(api.calls.find((c) => c.key === key(createApiKey))?.body).toEqual({
      kind: 'gateway',
      name: 'Reading app',
      expiresInDays: 90,
    });
  });

  it('revokes a key only after asking', async () => {
    const keys = [apiKey(1)];
    const api = start(
      {
        ...lists(keys),
        [key(revokeApiKey, { keyId: uuid(1) })]: () => {
          keys[0] = apiKey(1, { status: 'revoked', revokedAt: AT });
          return answer(revokeApiKey, keys[0]);
        },
      },
      '/admin/api-keys',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Nightly export' }));
    const ask = screen.getByRole('dialog', { name: 'Revoke Nightly export?' });
    expect(api.calls.some((c) => c.key.endsWith('/revoke'))).toBe(false);
    fireEvent.click(within(ask).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Nightly export is revoked.')).toBeTruthy();
    await waitFor(() => expect(within(row('Nightly export')).getByText('Revoked')).toBeTruthy());
  });
});
