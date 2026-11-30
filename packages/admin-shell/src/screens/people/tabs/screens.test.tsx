// An account's v0.5 tabs wired to their routes: Devices (remove asks first), Consent (read only),
// Privacy (export, delete and cancel ask first; download is the browser's) and Messages (the
// delivery log). People show by name, from the account the page already read (once).
import { formatDateTime } from '@buffcore/i18n';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Handlers } from '../../../test/helpers.tsx';
import { MAX, operators } from '../../../test/inbox.tsx';
import { account, page, profile, row, startConsole, urls } from '../../../test/people.tsx';

const ACCOUNT = account.id;
const MIA = account.members[0]?.userId as string;
const LUIS = '01928c6e-0000-7000-8000-0000000000b9'; // left the account
const at = (day: number) => `2026-10-${String(day).padStart(2, '0')}T09:30:00.000Z`;
const open = (tab: string, handlers: Handlers, features: string[] = []) =>
  startConsole(
    {
      [`GET /v1/admin/accounts/${ACCOUNT}`]: () => ({ body: account }),
      'GET /v1/admin/profiles': () => page([row(profile)]),
      ...handlers,
    },
    `/people/accounts?account=${ACCOUNT}&tab=${tab}`,
    { features: ['profiles', ...features] },
  );
const rowOf = (text: string) => screen.getByText(text).closest('[role=row]') as HTMLElement;
const dialog = () => screen.getByRole('dialog');
// A refusal, not an outage: the console retries a 5xx, which only slows the test.
const fails = { status: 404, body: { code: 'not_found', messageKey: 'core.errors.notFound' } };

afterEach(() => vi.restoreAllMocks());

describe('People › Account › Devices', () => {
  const device = {
    id: '01928c6e-0000-7000-8000-0000000000d1',
    accountId: ACCOUNT,
    name: 'Kitchen tablet',
    profileIds: [profile.id],
    createdBy: MIA,
    createdAt: at(2),
    lastSeenAt: null,
  };
  const list = `GET /v1/admin/accounts/${ACCOUNT}/devices`;
  const remove = `DELETE /v1/admin/devices/${device.id}`;

  it('names who set each device up and its profiles; removing asks first, then reads again', async () => {
    let items = [device];
    let refuse = true;
    const api = open(
      'devices',
      {
        [list]: () => page(items),
        [remove]: () => {
          if (refuse) return fails;
          items = [];
          return { body: { ok: true } };
        },
      },
      ['devices'],
    );
    const tablet = await screen.findByText('Kitchen tablet');
    const r = tablet.closest('[role=row]') as HTMLElement;
    expect(within(r).getByText('Zoe Learner')).toBeTruthy();
    expect(within(r).getByText('by Mia Member')).toBeTruthy();
    expect(within(r).getByText('Not used yet')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Kitchen tablet' }));
    expect(within(dialog()).getByText('Recorded in the audit log.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === remove)).toBe(false);
    // A failure stays in the dialog, to try again.
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove' }));
    expect(await within(dialog()).findByRole('alert')).toBeTruthy();
    refuse = false;
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Kitchen tablet was removed.')).toBeTruthy();
    expect(await screen.findByText(/^No devices in profile mode/)).toBeTruthy();
    const removed = api.calls.filter((c) => c.key === remove);
    expect(removed).toHaveLength(2);
    expect(removed[0]?.headers['idempotency-key']).toBeTruthy();
    // The account is an audited read: the tab never reads it again.
    expect(api.calls.filter((c) => c.key === `GET /v1/admin/accounts/${ACCOUNT}`)).toHaveLength(1);
  });

  it('says when the list couldn’t be read, and reads it again', async () => {
    let up = false;
    open('devices', { [list]: () => (up ? page([device]) : fails) }, ['devices']);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    up = true;
    expect(await screen.findByText('Kitchen tablet')).toBeTruthy();
  });
});

describe('People › Account › Consent', () => {
  const consent = {
    id: '01928c6e-0000-7000-8000-0000000000e1',
    accountId: ACCOUNT,
    profileId: profile.id,
    kind: 'parental',
    method: 'test',
    reference: 'test:1',
    text: { versionId: '01928c6e-0000-7000-8000-0000000000e9', versionNo: 2, locale: 'es' },
    givenBy: MIA,
    givenAt: at(3),
    withdrawnAt: at(5),
    withdrawnBy: LUIS,
  };
  const list = `GET /v1/admin/accounts/${ACCOUNT}/consents`;
  const kind = { about: 'profile', required: true, text: 'parental', methods: ['test'] };
  const kinds = {
    'GET /v1/consent/kinds': () => ({
      body: { kinds: [{ ...kind, key: 'parental', label: 'Parental consent' }] },
    }),
  };

  it('shows each record by name: the kind by its label, BuffCore’s test method by its own', async () => {
    const more = { ...consent, id: '01928c6e-0000-7000-8000-0000000000e2', profileId: null };
    open(
      'consent',
      {
        ...kinds,
        [list]: () =>
          urls.at(-1)?.includes('cursor=') ? page([more]) : page([consent], consent.id),
      },
      ['consent'],
    );
    const r = (await screen.findAllByText('Parental consent'))[0]?.closest(
      '[role=row]',
    ) as HTMLElement;
    expect(within(r).getByText('For Zoe Learner')).toBeTruthy();
    expect(within(r).getByText('Test (development only)')).toBeTruthy();
    expect(within(r).getByText('Version 2')).toBeTruthy();
    expect(within(r).getByText('Mia Member')).toBeTruthy();
    // Someone who left is gone, never an ID.
    expect(
      within(r).getByText(`By No longer here, ${formatDateTime('en', consent.withdrawnAt)}`),
    ).toBeTruthy();
    expect(urls.some((u) => u.includes(`/v1/admin/accounts/${ACCOUNT}/consents?limit=50`))).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('For the account')).toBeTruthy();
  });

  it('says when none is recorded', async () => {
    open('consent', { ...kinds, [list]: () => page([]) }, ['consent']);
    expect(await screen.findByText('No consent recorded yet.')).toBeTruthy();
  });
});

describe('People › Account › Messages', () => {
  const message = {
    id: '01928c6e-0000-7000-8000-0000000000f1',
    kind: 'notes.reminder',
    label: 'Note reminder',
    channel: 'email',
    recipientKind: 'member',
    to: 'Mia Member',
    locale: 'en',
    at: at(6),
    status: 'queued',
    reason: null,
    heldUntil: null,
    title: null,
  };
  const list = `GET /v1/admin/accounts/${ACCOUNT}/notifications`;

  it('shows each kind by its name, a queued message as waiting, and someone gone as gone', async () => {
    const gone = { ...message, id: '01928c6e-0000-7000-8000-0000000000f2', to: null };
    open('messages', { [list]: () => page([message, { ...gone, status: 'no-service' }]) });
    await screen.findByText('Waiting to send');
    const queued = rowOf('Waiting to send');
    expect(within(queued).getByText('Note reminder')).toBeTruthy();
    expect(screen.queryByText('notes.reminder')).toBeNull();
    expect(within(rowOf('Not sent')).getByText('No longer here')).toBeTruthy();
  });

  it('says when nothing was sent, and when the log couldn’t be read', async () => {
    open('messages', { [list]: () => page([]) });
    expect(await screen.findByText('Nothing has been sent to this account yet.')).toBeTruthy();
    cleanup();
    open('messages', { [list]: () => fails });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('People › Account › Privacy', () => {
  const request = {
    id: '01928c6e-0000-7000-8000-0000000000a7',
    type: 'export',
    accountId: ACCOUNT,
    profileId: null,
    status: 'ready',
    askedBy: MAX,
    askedByKind: 'operator',
    askedAt: at(7),
    holdUntil: null,
    expiresAt: '2099-01-01T00:00:00.000Z',
    endedAt: at(7),
  };
  const held = {
    ...request,
    id: '01928c6e-0000-7000-8000-0000000000a8',
    type: 'deletion',
    status: 'waiting',
    askedBy: MIA,
    askedByKind: 'member',
    holdUntil: at(21),
    expiresAt: null,
    endedAt: null,
  };
  const list = `GET /v1/admin/accounts/${ACCOUNT}/privacy/requests`;
  const settings = {
    'GET /v1/privacy/settings': () => ({ body: { holdDays: 14, exportDays: 3 } }),
  };

  it('exports and deletes after asking, with the product’s days; each is a write', async () => {
    let items: unknown[] = [];
    const api = open('privacy', {
      ...settings,
      ...operators,
      [list]: () => page(items),
      [`POST /v1/admin/accounts/${ACCOUNT}/privacy/exports`]: () => {
        items = [{ ...request, status: 'waiting', expiresAt: null, endedAt: null }];
        return { body: items[0] };
      },
      [`POST /v1/admin/accounts/${ACCOUNT}/privacy/deletions`]: () => {
        items = [held, ...items];
        return { body: held };
      },
    });
    expect(await screen.findByText(/kept for 3 days/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export data' }));
    expect(within(dialog()).getByText(/for 3 days, then it’s removed/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Export data' }));
    expect(await screen.findByText('The export is being made.')).toBeTruthy();
    // Being made: asked by the Owner, by name; no second export meanwhile.
    expect(await screen.findByText('Being made')).toBeTruthy();
    expect(within(rowOf('Being made')).getByText('Max Member')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export data' })).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(within(dialog()).getByText(/After 14 days/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete account' }));
    expect(
      await screen.findByText(`This account will be deleted on ${formatDateTime('en', at(21))}`),
    ).toBeTruthy();
    const asked = api.calls.find((c) => c.key.endsWith('/privacy/deletions'));
    expect(asked?.body).toEqual({});
  });

  it('cancels the held deletion from its banner (one Cancel), after asking', async () => {
    let items: unknown[] = [held];
    const cancel = `POST /v1/admin/privacy/requests/${held.id}/cancel`;
    const api = open('privacy', {
      ...settings,
      ...operators,
      [list]: () => page(items),
      [cancel]: () => {
        items = [{ ...held, status: 'cancelled', endedAt: at(8) }];
        return { body: items[0] };
      },
    });
    expect(await screen.findByText('Mia Member asked.', { exact: false })).toBeTruthy();
    const cancels = screen.getAllByRole('button', { name: 'Cancel deletion' });
    expect(cancels).toHaveLength(1);
    fireEvent.click(cancels[0] as HTMLElement);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel deletion' }));
    expect(await screen.findByText('The deletion was cancelled.')).toBeTruthy();
    expect(api.calls.filter((c) => c.key === cancel)).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel deletion' })).toBeNull(),
    );
  });

  it('downloads a ready export through the browser; one past its date shows removed', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const old = {
      ...request,
      id: '01928c6e-0000-7000-8000-0000000000a9',
      askedByKind: 'system',
      expiresAt: at(1),
    };
    open('privacy', { ...settings, ...operators, [list]: () => page([request, old]) });
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.href).toBe(`http://api.test/v1/admin/privacy/requests/${request.id}/download`);
    expect(within(rowOf('Removed')).getByText('The system')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(1);
  });

  it('says when the requests couldn’t be read', async () => {
    open('privacy', { ...settings, ...operators, [list]: () => fails });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
