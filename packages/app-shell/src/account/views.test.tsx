import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { configureThemes } from '../themes.ts';
import {
  ConsentsView,
  ConsentView,
  DevicesView,
  NotificationSettingsView,
  NotificationsView,
  PrivacyView,
} from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noop = () => {};
const asking = () => ({ onConfirm: vi.fn(), onCancel: vi.fn() });
const now = Date.UTC(2026, 9, 12, 16, 0);

describe('ConsentView', () => {
  const text = {
    title: 'Permission for a child',
    body: 'First paragraph.\n\nSecond paragraph.',
    locale: 'en',
    locales: ['en', 'es'],
  };
  const base = { text, onLocale: noop, onAgree: noop, onBack: noop };

  it('shows the text in paragraphs, whom it is for, and agrees', () => {
    const onAgree = vi.fn();
    show(<ConsentView {...base} about="Theo" onAgree={onAgree} testMethod />);
    screen.getByText('Consent for Theo');
    screen.getByText('First paragraph.');
    screen.getByText('Second paragraph.');
    screen.getByText(/Development only: the test method passes/);
    fireEvent.click(button('I agree'));
    expect(onAgree).toHaveBeenCalledOnce();
  });

  it('offers the languages that have the text, each in its own name', () => {
    const onLocale = vi.fn();
    show(<ConsentView {...base} onLocale={onLocale} />);
    screen.getByText('Consent for this account');
    fireEvent.click(screen.getByRole('radio', { name: /español/ }));
    expect(onLocale).toHaveBeenCalledWith('es');
  });

  it('offers no choice when one language has it, and shows the product check', () => {
    show(
      <ConsentView {...base} text={{ ...text, locales: ['en'] }} verification="A card check." />,
    );
    expect(screen.queryByText('Read it in')).toBeNull();
    screen.getByText('A card check.');
  });

  it('says why nothing was recorded, gently', () => {
    show(<ConsentView {...base} error="notVerified" />);
    screen.getByText(/That check didn't pass/);
    cleanup();
    show(<ConsentView {...base} error="changed" />, 'es');
    screen.getByText(/Este texto se acaba de actualizar/);
  });
});

describe('ConsentsView', () => {
  const consents = [
    {
      id: 'c2',
      label: 'Permission for a child',
      about: 'Mia',
      required: true,
      givenBy: 'Ana Rivera',
      givenAt: '2026-09-02T17:35:00Z',
    },
    {
      id: 'c1',
      label: 'Weekly emails',
      required: false,
      givenBy: 'Ana Rivera',
      givenAt: '2026-09-02T17:30:00Z',
      withdrawnBy: 'Luis Rivera',
      withdrawnAt: '2026-09-28T07:45:00Z',
    },
  ];

  it('names who gave or withdrew each one, and when', () => {
    const onWithdraw = vi.fn();
    show(<ConsentsView consents={consents} onWithdraw={onWithdraw} onBack={noop} />);
    screen.getByText('For Mia: given by Ana Rivera on September 2, 2026');
    screen.getByText('For the account: withdrawn by Luis Rivera on September 28, 2026');
    screen.getByText('Withdrawn');
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(1);
    fireEvent.click(button('Withdraw'));
    expect(onWithdraw).toHaveBeenCalledWith('c2');
  });

  it('asks first, saying what withdrawing stops', () => {
    const ask = asking();
    show(
      <ConsentsView
        consents={consents}
        onWithdraw={noop}
        withdrawing={{ ...ask, id: 'c2' }}
        onBack={noop}
      />,
    );
    screen.getByText(/Mia stops using the app at once/);
    screen.getByText('The record stays, marked as withdrawn.');
    fireEvent.click(button('Keep it'));
    expect(ask.onCancel).toHaveBeenCalled();
  });

  it('says what stops for the account, or that an optional one stops counting', () => {
    const given = { label: 'Terms', givenBy: 'Ana Rivera', givenAt: '2026-09-02T17:30:00Z' };
    const account = { ...given, id: 'a', required: true };
    const optional = { ...given, id: 'o', required: false };
    show(
      <ConsentsView
        consents={[account, optional]}
        onWithdraw={noop}
        withdrawing={{ ...asking(), id: 'a' }}
        onBack={noop}
      />,
    );
    screen.getByText(/The account stops being used at once/);
    cleanup();
    show(
      <ConsentsView
        consents={[account, optional]}
        onWithdraw={noop}
        withdrawing={{ ...asking(), id: 'o', failed: true }}
        onBack={noop}
      />,
    );
    screen.getByText('It stops counting at once.');
    screen.getByText(/Something went wrong/);
  });

  it('says when there are none', () => {
    show(<ConsentsView consents={[]} onWithdraw={noop} onBack={noop} />);
    screen.getByText('No consent has been given yet.');
  });
});

describe('DevicesView', () => {
  const devices = [
    {
      id: 'd1',
      name: 'Kitchen tablet',
      profiles: ['Mia', 'Theo'],
      lastSeenAt: '2026-10-12T14:00:00Z',
    },
    { id: 'd2', name: 'Ana’s phone', profiles: ['Mia'], lastSeenAt: null, current: true },
  ];
  const base = { devices, onRemove: noop, onAdd: noop, onBack: noop, now };

  it('lists who may use each device and when it was used', () => {
    const onRemove = vi.fn();
    const onAdd = vi.fn();
    show(<DevicesView {...base} onRemove={onRemove} onAdd={onAdd} />);
    screen.getByText('Mia and Theo · used 2 hours ago');
    screen.getByText('Mia · not used yet');
    screen.getByText('This device');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0] as HTMLElement);
    expect(onRemove).toHaveBeenCalledWith('d1');
    fireEvent.click(button(/Set up a device/));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('asks before removing one, in Spanish too', () => {
    const ask = asking();
    show(<DevicesView {...base} removing={{ ...ask, id: 'd1' }} />, 'es');
    screen.getByText('¿Quitar Kitchen tablet?');
    screen.getByText(/Deja de funcionar para Mia y Theo/);
    screen.getByText('Mia y Theo · usado hace 2 horas');
  });

  it('says when there are none', () => {
    show(<DevicesView {...base} devices={[]} />);
    screen.getByText('No devices are set up for profiles yet.');
  });
});

describe('NotificationSettingsView', () => {
  const kinds = [
    {
      key: 'weekly',
      label: 'Weekly report',
      channels: ['email', 'push'] as const,
      off: ['push'] as const,
    },
  ];
  const quiet = { on: true, from: '21:00', to: '07:00', timeZone: 'America/New_York' };
  const base = { kinds, onChannel: noop, quiet, onQuiet: noop, onSave: noop, onBack: noop };

  it('turns a channel of a kind on or off', () => {
    const onChannel = vi.fn();
    show(<NotificationSettingsView {...base} onChannel={onChannel} />);
    const push = screen.getByRole('switch', { name: 'Weekly report: Phone notifications' });
    expect(push.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(push);
    expect(onChannel).toHaveBeenCalledWith('weekly', 'push', true);
  });

  it('shows quiet hours through Intl, in the time zone, and turns them off', () => {
    const onQuiet = vi.fn();
    show(<NotificationSettingsView {...base} onQuiet={onQuiet} />);
    button('From, 9:00 PM');
    button('Until, 7:00 AM');
    screen.getByText('Times are in America/New York.');
    fireEvent.click(screen.getByRole('switch', { name: 'Quiet hours' }));
    expect(onQuiet).toHaveBeenCalledWith({ ...quiet, on: false });
  });

  it('saves only a change, and says when it saved or failed', () => {
    const onSave = vi.fn();
    const { rerender } = show(<NotificationSettingsView {...base} onSave={onSave} saved />);
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    screen.getByText('Saved');
    expect(screen.queryByRole('button', { name: /From/ })).not.toBeNull();
    rerender(
      <I18nProvider translator={createI18n({ catalogs: [shellCatalog], locale: 'en' })}>
        <NotificationSettingsView
          {...base}
          quiet={{ ...quiet, on: false }}
          onSave={onSave}
          changed
          failed
        />
      </I18nProvider>,
    );
    expect(screen.queryByRole('button', { name: /From/ })).toBeNull();
    screen.getByText(/Something went wrong/);
    fireEvent.click(button('Save'));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('says when nothing can be turned off', () => {
    show(<NotificationSettingsView {...base} kinds={[]} />);
    screen.getByText('There is nothing to turn off here.');
  });
});

describe('NotificationsView', () => {
  const items = [
    { id: 'n2', title: 'A note was shared', at: now - 5 * 60_000, read: false },
    { id: 'n1', title: 'Weekly report', at: now - 86_400_000, read: true },
  ];
  const base = { items, onOpen: noop, onReadAll: noop, onSettings: noop, onBack: noop, now };

  it('opens one, marks all read while some are unread, and opens the settings', () => {
    const onOpen = vi.fn();
    const onReadAll = vi.fn();
    const onSettings = vi.fn();
    show(
      <NotificationsView {...base} onOpen={onOpen} onReadAll={onReadAll} onSettings={onSettings} />,
    );
    screen.getByText('5 minutes ago');
    fireEvent.click(button(/A note was shared/));
    expect(onOpen).toHaveBeenCalledWith('n2');
    fireEvent.click(button(/Mark all read/));
    expect(onReadAll).toHaveBeenCalledOnce();
    fireEvent.click(button('Notification settings'));
    expect(onSettings).toHaveBeenCalledOnce();
  });

  it('offers no "mark all read" when all are read, and says when there are none', () => {
    show(<NotificationsView {...base} items={[items[1] as (typeof items)[1]]} />);
    expect(screen.queryByRole('button', { name: /Mark all read/ })).toBeNull();
    cleanup();
    show(<NotificationsView {...base} items={[]} />);
    screen.getByText('Nothing here yet.');
  });
});

describe('PrivacyView', () => {
  const base = {
    export: { status: 'none' as const },
    onExport: noop,
    onDownload: noop,
    holdDays: 14,
    onDelete: noop,
    onCancelDeletion: noop,
    onBack: noop,
  };

  it('asks for a copy and offers deletion with its hold', () => {
    const onExport = vi.fn();
    const onDelete = vi.fn();
    show(<PrivacyView {...base} onExport={onExport} onDelete={onDelete} />);
    screen.getByText(/deleted after 14 days/);
    fireEvent.click(button(/Ask for a copy/));
    expect(onExport).toHaveBeenCalledOnce();
    fireEvent.click(button(/Delete the account/));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('shows each state of the copy', () => {
    show(<PrivacyView {...base} export={{ status: 'waiting' }} />);
    screen.getByText('Being made');
    expect(screen.queryByRole('button', { name: /Ask for a copy/ })).toBeNull();
    cleanup();
    const onDownload = vi.fn();
    show(
      <PrivacyView
        {...base}
        export={{ status: 'ready', expiresAt: '2026-10-19T16:00:00Z' }}
        onDownload={onDownload}
      />,
    );
    screen.getByText('Your copy is ready. You can download it until October 19, 2026.');
    fireEvent.click(button(/Download/));
    expect(onDownload).toHaveBeenCalledOnce();
    cleanup();
    show(
      <PrivacyView {...base} export={{ status: 'expired', expiresAt: '2026-09-21T09:00:00Z' }} />,
    );
    screen.getByText(/until September 21, 2026. Ask for a new one./);
    cleanup();
    show(<PrivacyView {...base} export={{ status: 'failed' }} />);
    screen.getByText(/We couldn't make your copy/);
  });

  it('asks before deleting, naming the hold', () => {
    const ask = asking();
    show(<PrivacyView {...base} deleting={ask} />);
    screen.getByText('Delete the account?');
    screen.getByText(/Everything is deleted in 14 days/);
    fireEvent.click(button('Delete'));
    expect(ask.onConfirm).toHaveBeenCalledOnce();
  });

  it('shows a held deletion with its date, and keeps the account', () => {
    const onCancelDeletion = vi.fn();
    show(
      <PrivacyView
        {...base}
        deletion={{ holdUntil: '2026-10-26T16:00:00Z' }}
        onCancelDeletion={onCancelDeletion}
      />,
    );
    screen.getByText('This account will be deleted on October 26, 2026');
    expect(screen.queryByRole('button', { name: /Delete the account/ })).toBeNull();
    fireEvent.click(button(/Keep the account/));
    expect(onCancelDeletion).toHaveBeenCalledOnce();
  });

  it('asks for a recent sign-in', () => {
    const onSignIn = vi.fn();
    const onClose = vi.fn();
    show(<PrivacyView {...base} signInAgain={{ onSignIn, onClose }} />, 'es');
    screen.getByText('Primero vuelve a iniciar sesión');
    fireEvent.click(button('Iniciar sesión'));
    fireEvent.click(button('Ahora no'));
    expect(onSignIn).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalled();
  });
});
