// Admin › API keys and the OAuth consent page (v0.6, version P2): a person by name and never an ID,
// whether each key works now, Revoke only where it would change something, gateway spend, tabs
// only for features that are on, a secret shown once, and every change asked first. English and
// en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../../test/helpers.tsx';
import { OAuthConsentView } from '../../sign-in/OAuthConsentView.tsx';
import { ApiKeysView, type ApiKeysViewProps } from './ApiKeysView.tsx';
import { NewKeySheet, RegisterClientSheet } from './KeySheets.tsx';
import { ApiKeysScene } from './scenes.tsx';
import type { ApiKey, McpClient } from './types.ts';

const AT = '2026-10-13T14:30:00.000Z';
const ANA = '01928c6e-5000-7000-8000-000000000001';
const GONE = '01928c6e-5000-7000-8000-000000000099';

const key = (id: string, over: Partial<ApiKey>): ApiKey => ({
  id,
  kind: 'api',
  name: 'Nightly export',
  prefix: 'sk_api_7Fq2',
  operatorId: ANA,
  roles: ['support'],
  status: 'active',
  createdAt: AT,
  expiresAt: AT,
  lastUsedAt: AT,
  revokedAt: null,
  ...over,
});

const keys = [
  key('k1', {}),
  key('k2', { name: 'Old script', operatorId: GONE, status: 'revoked', revokedAt: AT }),
  key('k3', { name: 'Checks', status: 'inactive', lastUsedAt: null }),
  key('g1', { kind: 'gateway', name: 'Reading app', prefix: 'sk_gw_c4Lm', roles: [] }),
];
const claude: McpClient = {
  id: 'c1',
  name: 'Claude',
  audience: 'operators',
  redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  createdBy: ANA,
  createdAt: AT,
  grants: 2,
  revokedAt: null,
};

const page: ApiKeysViewProps = {
  tab: 'api',
  keys,
  clients: [claude],
  gateway: true,
  names: { [ANA]: 'Ana Rivera' },
  spend: { g1: 3_418_200 },
  gatewayUrl: 'http://localhost:4300/v1/gateway',
  onTab: () => {},
  onNew: () => {},
  onRevokeKey: () => {},
  onRevokeClient: () => {},
  onDismissCreated: () => {},
};

describe('API keys', () => {
  it('names each key’s operator, never an ID, with its roles and whether it works', () => {
    const { container } = renderIn(<ApiKeysView {...page} />);
    expect(screen.getAllByText('Ana Rivera').length).toBeGreaterThan(0);
    expect(screen.getByText('No longer an operator')).toBeTruthy();
    expect(container.textContent).not.toContain(GONE);
    expect(screen.getAllByText('sk_api_7Fq2…')).toHaveLength(3);
    expect(screen.getByText('Works')).toBeTruthy();
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(screen.getByText('Its operator no longer holds its roles')).toBeTruthy();
    expect(screen.getByText('Revoked')).toBeTruthy();
    expect(screen.getByText('Never used')).toBeTruthy();
    expect(screen.queryByText('Reading app')).toBeNull();
  });

  it('offers Revoke only for a key that still works or could', () => {
    const onRevokeKey = vi.fn();
    renderIn(<ApiKeysView {...page} onRevokeKey={onRevokeKey} />);
    expect(screen.getAllByRole('button', { name: /^Revoke / })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Checks' }));
    expect(onRevokeKey).toHaveBeenCalledWith(keys[2]);
  });

  it('shows gateway keys with this month’s spend, and switches tabs', () => {
    const onTab = vi.fn();
    renderIn(<ApiKeysView {...page} tab="gateway" onTab={onTab} />);
    expect(screen.getByText('Reading app')).toBeTruthy();
    expect(screen.getByText('$3.42')).toBeTruthy();
    expect(screen.queryByText('Nightly export')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'MCP clients' }));
    expect(onTab).toHaveBeenCalledWith('clients');
  });

  it('shows MCP clients: who registered them, where they return, who they act for', () => {
    const onRevokeClient = vi.fn();
    renderIn(<ApiKeysView {...page} tab="clients" onRevokeClient={onRevokeClient} />);
    expect(screen.getByText('claude.ai')).toBeTruthy();
    expect(screen.getByText('Acting for 2 people')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Claude' }));
    expect(onRevokeClient).toHaveBeenCalledWith(claude);
  });

  it('shows no tabs without the gateway or MCP, and starts a new key', () => {
    const onNew = vi.fn();
    renderIn(<ApiKeysView {...page} gateway={false} clients={null} onNew={onNew} />);
    expect(screen.queryByRole('tab')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New API key' }));
    expect(onNew).toHaveBeenCalledWith('api');
  });

  it('shows a new key once, with how to use it, until Done', () => {
    const onDismissCreated = vi.fn();
    renderIn(
      <ApiKeysView
        {...page}
        tab="gateway"
        created={{ kind: 'gateway', name: 'Reading app', secret: 'sk_gw_SECRET', expiresAt: AT }}
        onDismissCreated={onDismissCreated}
      />,
    );
    expect(screen.getByText('sk_gw_SECRET')).toBeTruthy();
    expect(screen.getByText('http://localhost:4300/v1/gateway')).toBeTruthy();
    expect(screen.getByText(/You won't see it again/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "I've copied it" }));
    expect(onDismissCreated).toHaveBeenCalled();
  });

  it('shows a client’s ID with its secret, once', () => {
    renderIn(
      <ApiKeysView
        {...page}
        tab="clients"
        created={{ kind: 'client', name: 'Claude', clientId: 'mcp_x', secret: 'mcs_SECRET' }}
      />,
    );
    expect(screen.getByText('mcp_x')).toBeTruthy();
    expect(screen.getByText('mcs_SECRET')).toBeTruthy();
  });
});

describe('Making and revoking asks first', () => {
  it('a new API key carries only roles picked from the Owner’s, and needs a name and a role', () => {
    const onDraft = vi.fn();
    const draft = { name: '', roles: [], days: '90' as const };
    renderIn(
      <NewKeySheet
        kind="api"
        draft={draft}
        onDraft={onDraft}
        roles={['owner', 'support']}
        onContinue={() => {}}
        onClose={() => {}}
      />,
    );
    const sheet = screen.getByRole('dialog', { name: 'New API key' });
    expect(
      (within(sheet).getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Owner' }));
    expect(onDraft).toHaveBeenCalledWith({ ...draft, roles: ['owner'] });
    expect(within(sheet).getByRole('option', { name: '1 year' })).toBeTruthy();
  });

  it('a gateway key needs only a name; a client needs a name and a return address', () => {
    renderIn(
      <NewKeySheet
        kind="gateway"
        draft={{ name: 'App', roles: [], days: '30' }}
        onDraft={() => {}}
        roles={['owner']}
        onContinue={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.queryByRole('switch')).toBeNull();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('registering a client asks for a return address', () => {
    renderIn(
      <RegisterClientSheet
        draft={{ name: 'Claude Code', redirects: '' }}
        onDraft={() => {}}
        onContinue={() => {}}
        onClose={() => {}}
      />,
    );
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // Whom it acts for is asked only with the user door on.
    expect(screen.queryByLabelText('Who it acts for')).toBeNull();
  });

  it('registering a client with the user door on asks whom it acts for', () => {
    const onDraft = vi.fn();
    renderIn(
      <RegisterClientSheet
        draft={{ name: 'Claude', redirects: 'https://claude.ai/cb' }}
        onDraft={onDraft}
        onContinue={() => {}}
        onClose={() => {}}
        audiences
      />,
    );
    fireEvent.change(screen.getByLabelText('Who it acts for'), { target: { value: 'members' } });
    expect(onDraft).toHaveBeenCalledWith(expect.objectContaining({ audience: 'members' }));
  });

  it('says what a new key can do, that it shows once, and how to undo it', () => {
    renderIn(
      <ApiKeysScene
        {...page}
        sheet={{ kind: 'api', draft: { name: 'Weekly', roles: ['support'], days: '90' } }}
        asking="create"
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Make the API key Weekly?' });
    expect(
      within(dialog).getByText('It acts as you, with these roles only: support.'),
    ).toBeTruthy();
    expect(within(dialog).getByText('It works for 90 days.')).toBeTruthy();
    expect(within(dialog).getByText(/shown once/)).toBeTruthy();
  });

  it('revoking a key or a client says what stops, and that it can’t come back', () => {
    const one = renderIn(<ApiKeysScene {...page} asking={{ revoke: 'k1' }} />);
    expect(screen.getByRole('dialog', { name: 'Revoke Nightly export?' }).textContent).toContain(
      "A revoked key can't work again",
    );
    one.unmount();
    renderIn(<ApiKeysScene {...page} tab="clients" asking={{ revoke: 'c1' }} />);
    expect(screen.getByText('The 2 people it acts for lose it at once.')).toBeTruthy();
  });

  it('a scene opens the sheet it names', () => {
    renderIn(
      <ApiKeysScene
        {...page}
        tab="clients"
        sheet={{ kind: 'clients', draft: { name: 'Claude Code', redirects: 'http://x/cb' } }}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Register a client' })).toBeTruthy();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<ApiKeysView {...page} tab="clients" />, 'en-XA');
    const data = ['Ana Rivera', 'Claude', 'c1', 'claude.ai', formatDateTime('en-XA', AT)];
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('OAuth consent', () => {
  const props = {
    product: 'Playground',
    env: 'development' as const,
    client: { name: 'Claude', redirectHost: 'claude.ai' },
    person: { name: 'Ana Rivera', email: 'ana@example.test', roles: ['owner'] },
    onAllow: () => {},
    onDeny: () => {},
    onSignOut: () => {},
    onConsole: () => {},
  };

  it('says who it acts as, what it may do, how long, and where it returns', () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    renderIn(<OAuthConsentView {...props} onAllow={onAllow} onDeny={onDeny} />);
    expect(screen.getByRole('heading', { name: 'Allow Claude to act as you in Playground?' }));
    expect(screen.getByText(/signed in as Ana Rivera \(ana@example.test\)/)).toBeTruthy();
    expect(screen.getByText(/waits in AI drafts/)).toBeTruthy();
    expect(screen.getByText(/renews for up to 30 days/)).toBeTruthy();
    expect(screen.getByText('claude.ai')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onAllow).toHaveBeenCalled();
    expect(onDeny).toHaveBeenCalled();
  });

  it('says a link naming no registered client doesn’t work', () => {
    const onConsole = vi.fn();
    renderIn(<OAuthConsentView {...props} client={null} onConsole={onConsole} />);
    expect(screen.getByRole('heading', { name: "This link doesn't work" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the console' }));
    expect(onConsole).toHaveBeenCalled();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<OAuthConsentView {...props} />, 'en-XA');
    const data = ['Playground', 'Claude', 'Ana Rivera', 'ana@example.test', 'claude.ai'];
    expect(plainEnglish(container, data)).toEqual([]);
  });
});
