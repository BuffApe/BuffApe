// The user door's views (prototypes until approved): the AI clients a member allowed, the page that
// asks them to allow one, and the API keys they make. English, Spanish, and the pseudo-locale.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { configureThemes } from '../themes.ts';
import {
  type AiClient,
  ClientConsentView,
  type ClientConsentViewProps,
  ClientsView,
  KeysView,
  type KeysViewProps,
  type MemberKey,
} from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noop = () => {};
const now = Date.UTC(2026, 9, 30, 12, 0);

const claude: AiClient = {
  id: 'c1',
  name: 'Claude',
  accounts: ['Rivera Studio'],
  connectedAt: '2026-10-12T09:00:00.000Z',
  lastActedAt: '2026-10-30T10:00:00.000Z',
};
const editor: AiClient = {
  id: 'c2',
  name: 'Cursor',
  accounts: ['Rivera Studio'],
  connectedAt: '2026-10-20T09:00:00.000Z',
  lastActedAt: null,
};

describe('ClientsView', () => {
  const base = { accountName: 'Rivera Studio', onRevoke: noop, onKeys: noop, onBack: noop, now };

  it('says what to do when none is connected', () => {
    show(<ClientsView {...base} clients={[]} />);
    screen.getByText(/No AI client is connected/);
  });

  it('lists each client with what it can do and when it last acted', () => {
    show(<ClientsView {...base} clients={[claude, editor]} />);
    screen.getByText('Claude');
    screen.getByText('Cursor');
    expect(screen.getAllByText(/does what you can do in Rivera Studio/)).toHaveLength(2);
    screen.getByText(/Last acted 2 hours ago/);
    screen.getByText(/Has not acted yet/);
  });

  it('asks before disconnecting, then disconnects', () => {
    const onRevoke = vi.fn();
    const asking = { onConfirm: vi.fn(), onCancel: vi.fn() };
    const { rerender } = show(
      <ClientsView {...base} clients={[claude, editor]} onRevoke={onRevoke} />,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0] as HTMLElement);
    expect(onRevoke).toHaveBeenCalledWith('c1');
    rerender(
      <I18nProvider translator={createI18n({ catalogs: [shellCatalog], locale: 'en' })}>
        <ClientsView {...base} clients={[claude, editor]} revoking={{ id: 'c1', ...asking }} />
      </I18nProvider>,
    );
    screen.getByText('Disconnect Claude?');
    screen.getByText(/stops being able to act for you at once/);
    fireEvent.click(button('Keep it'));
    expect(asking.onCancel).toHaveBeenCalled();
  });
});

describe('ClientConsentView', () => {
  const accounts = [
    { id: 'a1', name: 'Rivera Studio' },
    { id: 'a2', name: 'Home' },
  ];
  const base: ClientConsentViewProps = {
    client: { name: 'Claude', redirectHost: 'claude.ai' },
    person: { name: 'Ana Rivera', email: 'ana@example.test' },
    accounts: accounts.slice(0, 1),
    accountId: 'a1',
    onAccount: noop,
    onAllow: noop,
    onDeny: noop,
  };

  it('names the client, the person, the account and what it can do, in plain words', () => {
    show(<ClientConsentView {...base} />);
    screen.getByText('Allow Claude to act for you?');
    screen.getByText('You are signed in as Ana Rivera (ana@example.test).');
    screen.getByText('See what you can see in Rivera Studio.');
    screen.getByText(/recorded under your name and Claude’s/);
    screen.getByText(/Things that always need a person still ask you first/);
    // Who asks and where it goes back to are one line beside the heading, not fine print.
    screen.getByText('From Claude, at claude.ai. When you answer, you go back there.');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('allows or denies', () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    show(<ClientConsentView {...base} onAllow={onAllow} onDeny={onDeny} />);
    fireEvent.click(button('Allow'));
    fireEvent.click(button('Deny'));
    expect(onAllow).toHaveBeenCalledOnce();
    expect(onDeny).toHaveBeenCalledOnce();
  });

  it('lets a member of two accounts choose the one it acts in', () => {
    const onAccount = vi.fn();
    show(<ClientConsentView {...base} accounts={accounts} onAccount={onAccount} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Home' }));
    expect(onAccount).toHaveBeenCalledWith('a2');
  });

  it('says a link that names no client does not work, and says when the answer failed', () => {
    const broken = show(<ClientConsentView {...base} client={null} />);
    screen.getByText('This link doesn’t work');
    broken.unmount();
    show(<ClientConsentView {...base} failed busy="allow" />);
    screen.getByText(/Nothing changed: try again/);
  });

  it('reads in Spanish', () => {
    show(<ClientConsentView {...base} />, 'es');
    screen.getByText('De Claude, en claude.ai. Cuando respondas, volverás allí.');
    screen.getByText('¿Permitir que Claude actúe por ti?');
    button('Permitir');
  });
});

describe('KeysView', () => {
  const ci: MemberKey = {
    id: 'k1',
    name: 'Nightly export',
    prefix: 'bk_7Fq2',
    expiresAt: '2027-01-20T00:00:00.000Z',
    lastUsedAt: '2026-10-29T12:00:00.000Z',
  };
  const old: MemberKey = {
    id: 'k2',
    name: 'Old script',
    prefix: 'bk_c4Lm',
    expiresAt: '2026-09-01T00:00:00.000Z',
    lastUsedAt: null,
  };
  const base: KeysViewProps = {
    accountName: 'Rivera Studio',
    keys: [],
    onNew: noop,
    onRevoke: noop,
    onBack: noop,
    now,
  };

  it('says there are none, and makes one', () => {
    const onNew = vi.fn();
    show(<KeysView {...base} onNew={onNew} />);
    screen.getByText('You have no API keys.');
    fireEvent.click(button('Make a key'));
    expect(onNew).toHaveBeenCalled();
  });

  it('lists each key by its start, with expiry and last use, and marks one that expired', () => {
    show(<KeysView {...base} keys={[ci, old]} />);
    screen.getByText('Nightly export');
    screen.getByText(/Starts with bk_7Fq2/);
    screen.getByText(/Last used yesterday/);
    screen.getByText(/Never used/);
    screen.getByText('Expired');
  });

  it('makes a key from a name and how long it works', () => {
    const onMake = vi.fn();
    const onDays = vi.fn();
    const draft = { name: '', days: '90' as const, onName: noop, onDays, onMake, onClose: noop };
    const first = show(<KeysView {...base} draft={draft} />);
    expect(button('Make key').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: '365 days' }));
    expect(onDays).toHaveBeenCalledWith('365');
    first.unmount();
    show(<KeysView {...base} draft={{ ...draft, name: 'Nightly export' }} />);
    fireEvent.click(button('Make key'));
    expect(onMake).toHaveBeenCalled();
  });

  it('shows the secret once, with a way to copy it', () => {
    const onCopy = vi.fn();
    const onDone = vi.fn();
    show(
      <KeysView
        {...base}
        keys={[ci]}
        once={{
          name: 'Nightly export',
          secret: 'bk_7Fq2_made-up-secret',
          expiresAt: '2027-01-20T00:00:00.000Z',
          onCopy,
          onDone,
        }}
      />,
    );
    screen.getByText('bk_7Fq2_made-up-secret');
    screen.getByText(/the only time it is shown/);
    fireEvent.click(button('Copy key'));
    fireEvent.click(button('Done'));
    expect(onCopy).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it('asks before revoking', () => {
    const onConfirm = vi.fn();
    show(<KeysView {...base} keys={[ci]} revoking={{ id: 'k1', onConfirm, onCancel: noop }} />);
    screen.getByText('Revoke Nightly export?');
    screen.getByText(/stops working at once/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Revoke' }).at(-1) as HTMLElement);
    expect(onConfirm).toHaveBeenCalled();
  });
});
