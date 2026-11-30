// An account's v0.5 tabs (version C): Devices (removing one asks first, and says why it failed),
// Consent (read only), Privacy (export, delete with its hold, cancel; each asks first) and
// Messages (the delivery log). People show by name. English, Spanish and en-XA.
import { formatDateTime, formatList } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../../test/helpers.tsx';
import {
  AccountConsentTab,
  AccountDevicesTab,
  AccountMessagesTab,
  AccountPrivacyTab,
  ConsentView,
  DevicesView,
  MessagesView,
  PrivacyView,
} from './scenes.tsx';
import type { ConsentRow, DeviceRow, MessageRow, PrivacyRequestRow } from './types.ts';

const noop = () => undefined;
const SEEN = '2026-10-12T15:05:00.000Z';
const PAIRED = '2026-09-02T17:40:00.000Z';
const HELD = '2026-10-26T09:30:00.000Z';
const READY = '2026-10-19T15:11:00.000Z';
const REASON = 'storage: 503 Service Unavailable';
const BOUNCE = 'Mailbox full (552)';
const ID = 'ACC-4F7Q2';

const tablet: DeviceRow = {
  id: 'dev-1',
  name: 'Kitchen tablet',
  profiles: ['Mia', 'Theo'],
  pairedAt: PAIRED,
  pairedBy: 'Ana Rivera',
  lastSeenAt: SEEN,
};
const phone: DeviceRow = { ...tablet, id: 'dev-2', name: 'Spare phone', lastSeenAt: null };

const given: ConsentRow = {
  id: 'c1',
  kind: 'Parental consent',
  profile: 'Mia',
  method: 'Card check',
  textVersion: 2,
  textLocale: 'es',
  givenBy: 'Ana Rivera',
  givenAt: PAIRED,
  withdrawnAt: null,
  withdrawnBy: null,
};
const withdrawn: ConsentRow = {
  ...given,
  id: 'c2',
  kind: 'Voice practice',
  profile: null,
  withdrawnAt: SEEN,
  withdrawnBy: 'Luis Rivera',
};

const request: PrivacyRequestRow = {
  id: 'r1',
  type: 'export',
  about: 'account',
  profile: null,
  askedBy: 'Ana Rivera',
  askedAt: PAIRED,
  status: 'running',
  until: null,
  reason: null,
};
const ready: PrivacyRequestRow = { ...request, status: 'ready', until: READY };
const failed: PrivacyRequestRow = {
  ...request,
  id: 'r4',
  status: 'failed',
  until: SEEN,
  reason: REASON,
};
const held: PrivacyRequestRow = {
  ...request,
  id: 'r2',
  type: 'delete',
  status: 'held',
  until: HELD,
};
const goneProfile: PrivacyRequestRow = {
  ...held,
  id: 'r3',
  about: 'profile',
  status: 'done',
  until: SEEN,
};

const msg = (over: Partial<MessageRow>): MessageRow => ({
  id: over.status ?? 'm',
  label: 'Reminder',
  channel: 'email',
  to: 'Ana Rivera',
  locale: 'en',
  at: SEEN,
  status: 'sent',
  reason: null,
  heldUntil: null,
  title: null,
  ...over,
});
const messages: MessageRow[] = [
  msg({ status: 'delivered', channel: 'in-app', title: 'Your data is ready' }),
  msg({ status: 'bounced', reason: BOUNCE, to: 'Luis Rivera', locale: 'es' }),
  msg({ status: 'held', channel: 'push', to: 'Kitchen tablet', heldUntil: HELD }),
  msg({ status: 'failed', channel: 'push', reason: '410 Gone' }),
  msg({ status: 'queued' }),
  msg({ status: 'no-service', channel: 'push' }),
  msg({ status: 'sent' }),
];

const privacy = {
  requests: [] as PrivacyRequestRow[],
  exportDays: 7,
  holdDays: 14,
  onExport: noop,
  onDownload: noop,
  onDelete: noop,
  onCancel: noop,
};

const rowOf = (text: string) => screen.getByText(text).closest('[role=row]') as HTMLElement;
const dialog = () => screen.getByRole('dialog');

/** What the scenes show as written, in every language. */
const data = [
  // What Intl wrote (first, before its parts are removed): a list.
  formatList('en-XA', ['Mia', 'Theo']),
  ID,
  'Kitchen tablet',
  'Spare phone',
  'Mia',
  'Theo',
  'Ana Rivera',
  'Luis Rivera',
  'Parental consent',
  'Voice practice',
  'Card check',
  'Your data is ready',
  'Reminder',
  ...[SEEN, PAIRED, HELD, READY].map((d) => formatDateTime('en-XA', d)),
];

describe('DevicesView', () => {
  it('lists each device by name with its profiles, who set it up, and when it was last used', () => {
    const onRemove = vi.fn();
    renderIn(<DevicesView devices={[tablet, phone]} onRemove={onRemove} />);
    const row = rowOf('Kitchen tablet');
    expect(within(row).getByText('Mia and Theo')).toBeTruthy();
    expect(within(row).getByText('by Ana Rivera')).toBeTruthy();
    expect(within(row).getByText(formatDateTime('en', SEEN))).toBeTruthy();
    expect(within(rowOf('Spare phone')).getByText('Not used yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Spare phone' }));
    expect(onRemove).toHaveBeenCalledWith(phone);
  });

  it('says plainly when there are none', () => {
    renderIn(<DevicesView devices={[]} onRemove={noop} />);
    expect(screen.getByText(/No devices in profile mode/)).toBeTruthy();
  });

  it('asks before removing one, and says why it failed', () => {
    const { unmount } = renderIn(
      <AccountDevicesTab displayId={ID} devices={[tablet]} onRemove={noop} removing="dev-1" />,
    );
    expect(screen.getByRole('heading', { level: 1, name: ID })).toBeTruthy();
    expect(within(dialog()).getByText('Remove Kitchen tablet?')).toBeTruthy();
    expect(within(dialog()).getByText('It can no longer act as Mia and Theo.')).toBeTruthy();
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    unmount();
    renderIn(
      <AccountDevicesTab
        displayId={ID}
        devices={[tablet]}
        onRemove={noop}
        removing="dev-1"
        failed
      />,
    );
    expect(within(dialog()).getByText(/can’t reach the API/)).toBeTruthy();
  });
});

describe('ConsentView', () => {
  it('shows what was agreed and about whom, how, which text, who gave it, and any withdrawal', () => {
    renderIn(<ConsentView consents={[given, withdrawn]} />);
    const row = rowOf('Parental consent');
    expect(within(row).getByText('For Mia')).toBeTruthy();
    expect(within(row).getByText('Card check')).toBeTruthy();
    expect(within(row).getByText('Version 2')).toBeTruthy();
    expect(within(row).getByText('Spanish')).toBeTruthy();
    expect(within(row).getByText('Ana Rivera')).toBeTruthy();
    expect(within(row).getByText('Given')).toBeTruthy();
    const out = rowOf('Voice practice');
    expect(within(out).getByText('For the account')).toBeTruthy();
    expect(within(out).getByText('Withdrawn')).toBeTruthy();
    expect(within(out).getByText(`By Luis Rivera, ${formatDateTime('en', SEEN)}`)).toBeTruthy();
    // Read only: nothing to act on.
    expect(screen.queryByRole('button', { name: /withdraw/i })).toBeNull();
  });

  it('says when there is none, and when the list couldn’t be read', () => {
    const { unmount } = renderIn(<ConsentView consents={[]} />);
    expect(screen.getByText('No consent recorded yet.')).toBeTruthy();
    unmount();
    renderIn(<AccountConsentTab displayId={ID} consents={[]} unreadable />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('PrivacyView', () => {
  it('offers export and delete; nothing asked yet', () => {
    const onExport = vi.fn();
    const onDelete = vi.fn();
    renderIn(<PrivacyView {...privacy} onExport={onExport} onDelete={onDelete} />);
    expect(screen.getByText(/kept for 7 days/)).toBeTruthy();
    expect(screen.getByText(/after a hold of 14 days/)).toBeTruthy();
    expect(screen.getByText('No exports or deletions yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export data' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(onExport).toHaveBeenCalled();
    expect(onDelete).toHaveBeenCalled();
  });

  it('waits while an export is made, then offers its download', () => {
    const onDownload = vi.fn();
    const { unmount } = renderIn(<PrivacyView {...privacy} requests={[request]} />);
    expect(screen.getByRole('button', { name: 'Export data' })).toHaveProperty('disabled', true);
    expect(within(rowOf('Being made')).getByText('Ana Rivera')).toBeTruthy();
    unmount();
    renderIn(<PrivacyView {...privacy} requests={[ready]} onDownload={onDownload} />);
    const row = rowOf('Ready');
    expect(within(row).getByText(`Kept until ${formatDateTime('en', READY)}`)).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Download' }));
    expect(onDownload).toHaveBeenCalledWith(ready);
    expect(screen.getByText(/downloading are each recorded/)).toBeTruthy();
  });

  it('says why an export failed, and exports again', () => {
    const onExport = vi.fn();
    renderIn(<PrivacyView {...privacy} requests={[failed]} onExport={onExport} />);
    const row = rowOf('Couldn’t be made');
    expect(within(row).getByText(REASON)).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Export again' }));
    expect(onExport).toHaveBeenCalled();
  });

  it('shows a held deletion with its date and one way to cancel (the banner’s); no second deletion', () => {
    const onCancel = vi.fn();
    const heldProfile = { ...held, id: 'r5', about: 'profile' as const, profile: 'Mia' };
    renderIn(<PrivacyView {...privacy} requests={[held, heldProfile]} onCancel={onCancel} />);
    expect(
      screen.getByText(`This account will be deleted on ${formatDateTime('en', HELD)}`),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete account' })).toHaveProperty('disabled', true);
    // The account's own row has no Cancel; a profile's held deletion keeps its own.
    const [banner, profile] = screen.getAllByRole('button', { name: 'Cancel deletion' });
    expect(screen.getAllByRole('button', { name: 'Cancel deletion' })).toHaveLength(2);
    expect(within(rowOf('Profile: Mia')).getByRole('button')).toBe(profile);
    fireEvent.click(banner as HTMLElement);
    fireEvent.click(profile as HTMLElement);
    expect(onCancel).toHaveBeenNthCalledWith(1, held);
    expect(onCancel).toHaveBeenNthCalledWith(2, heldProfile);
  });

  it('names a deleted profile without its name, which went with it', () => {
    renderIn(<PrivacyView {...privacy} requests={[goneProfile]} />);
    expect(within(rowOf('Deleted')).getByText('A profile, now deleted')).toBeTruthy();
  });

  it('asks before exporting, deleting and cancelling', () => {
    const tab = { ...privacy, displayId: ID };
    const one = renderIn(<AccountPrivacyTab {...tab} asking="export" />);
    expect(within(dialog()).getByText('Export this account’s data?')).toBeTruthy();
    expect(within(dialog()).getByText(/for 7 days, then it’s removed/)).toBeTruthy();
    one.unmount();
    const two = renderIn(<AccountPrivacyTab {...tab} asking="delete" />);
    expect(within(dialog()).getByText('Delete this account?')).toBeTruthy();
    expect(within(dialog()).getByText(/After 14 days, everything in it is deleted/)).toBeTruthy();
    two.unmount();
    renderIn(<AccountPrivacyTab {...tab} requests={[held]} cancelling="r2" />);
    expect(within(dialog()).getByText('Cancel this account’s deletion?')).toBeTruthy();
  });
});

describe('MessagesView', () => {
  it('shows every outcome on each channel, with the reason or when it goes', () => {
    renderIn(<MessagesView messages={messages} />);
    expect(within(rowOf('Delivered')).getByText('Your data is ready')).toBeTruthy();
    expect(within(rowOf('Delivered')).getByText('In the app')).toBeTruthy();
    const bounced = rowOf('Bounced');
    expect(within(bounced).getByText(BOUNCE)).toBeTruthy();
    expect(within(bounced).getByText('No copy kept')).toBeTruthy();
    expect(within(bounced).getByText('Spanish')).toBeTruthy();
    expect(
      within(rowOf('Held for quiet hours')).getByText(`Sends on ${formatDateTime('en', HELD)}`),
    ).toBeTruthy();
    expect(within(rowOf('Failed')).getByText('410 Gone')).toBeTruthy();
    expect(within(rowOf('Not sent')).getByText(/No service for this channel is on/)).toBeTruthy();
    // Queued is waiting, never shown as sent; each kind shows by its name.
    const queued = rowOf('Waiting to send');
    expect(within(queued).getByText('Reminder')).toBeTruthy();
    expect(within(queued).queryByText('Sent')).toBeNull();
  });

  it('says when nothing was sent, and when the log couldn’t be read', () => {
    const { unmount } = renderIn(<MessagesView messages={[]} />);
    expect(screen.getByText('Nothing has been sent to this account yet.')).toBeTruthy();
    unmount();
    renderIn(<AccountMessagesTab displayId={ID} messages={[]} unreadable />);
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the tabs in other languages', () => {
  const all = (locale: string) =>
    renderIn(
      <>
        <AccountDevicesTab
          displayId={ID}
          devices={[tablet, phone]}
          onRemove={noop}
          removing="dev-1"
        />
        <ConsentView consents={[given, withdrawn]} />
        <AccountPrivacyTab
          {...privacy}
          displayId={ID}
          requests={[held, ready, failed, goneProfile]}
          asking="delete"
        />
        <MessagesView messages={messages} />
      </>,
      locale,
    );

  it('read in Spanish', () => {
    all('es');
    expect(screen.getAllByRole('tab', { name: 'Dispositivos' }).length).toBeGreaterThan(0);
    expect(screen.getByText('¿Eliminar esta cuenta?')).toBeTruthy();
    expect(screen.getByText('Retirado')).toBeTruthy();
    expect(screen.getByText('Rebotado')).toBeTruthy();
  });

  it('have no plain English in en-XA', () => {
    const { container } = all('en-XA');
    const languages = ['en', 'es'].map(
      (l) => new Intl.DisplayNames(['en-XA'], { type: 'language' }).of(l) ?? l,
    );
    expect(plainEnglish(container, [...data, ...languages])).toEqual([]);
  });
});
