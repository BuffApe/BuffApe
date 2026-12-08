// The People screens in the console: routes, search, sensitive reads, the test-profile flow.
import { CONSOLE_LANGUAGES, formatDateTime } from '@buffcore/i18n';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { plainEnglish } from '../../test/helpers.tsx';
import { alertItem, row as inboxRow, operators } from '../../test/inbox.tsx';
import {
  account,
  accountRow,
  page,
  profile,
  query,
  row,
  startConsole,
  testProfile,
  urls,
} from '../../test/people.tsx';

const notFound = { status: 404, body: { code: 'not_found', messageKey: 'core.errors.notFound' } };
const accountId = `GET /v1/admin/accounts/${account.id}`;
const profileId = (p: { id: string }) => `GET /v1/admin/profiles/${p.id}`;
/** Two open items about the account: what a support module would open. */
const support = {
  ...alertItem,
  id: '01928c6e-0000-7000-8000-0000000000d1',
  displayId: 'IN-SUP001',
  kind: 'support',
  subject: 'Cannot sign in',
  priority: 'high' as const,
  assigneeId: null,
  accountId: account.id,
  ref: 'support:1',
  detail: {},
};
const slow = {
  ...support,
  id: '01928c6e-0000-7000-8000-0000000000d2',
  displayId: 'IN-SUP002',
  subject: 'Slow to load',
  priority: 'normal' as const,
  ref: 'support:2',
};
const Tab = ({ id }: { id: string }) => <p>Notes of {id}</p>;
const people = {
  accountTabs: [{ key: 'notes', label: 'admin.people.field.name', screen: Tab }],
  profileTabs: [{ key: 'notes', label: 'admin.people.field.name', screen: Tab }],
};

describe('People › Accounts', () => {
  it('lists accounts, searches, and opens one; the list is not an audited view', async () => {
    const api = startConsole(
      {
        'GET /v1/admin/accounts': () => page(query('q') ? [accountRow] : []),
        [accountId]: () => ({ body: account }),
      },
      '/people/accounts',
    );
    expect(await screen.findByText('No accounts yet.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Accounts' })).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
    // Screen reads carry the screen key for the audit log.
    expect(api.calls.find((c) => c.key === 'GET /v1/admin/accounts')?.headers['x-ape-screen']).toBe(
      'people.accounts',
    );

    fireEvent.change(screen.getByLabelText('ID, name or email'), { target: { value: ' mia ' } });
    fireEvent.submit(screen.getByRole('search'));
    fireEvent.click(await screen.findByText('A-SEED01'));
    expect(await screen.findByRole('heading', { level: 1, name: 'A-SEED01' })).toBeTruthy();
    expect(urls.some((u) => u.includes('/v1/admin/accounts?') && u.includes('q=mia'))).toBe(true);
    expect(window.location.search).toContain('account=');
    // The search comes back with the Back button.
    fireEvent.click(screen.getByRole('button', { name: 'All accounts' }));
    expect(await screen.findByText('A-SEED01')).toBeTruthy();
    expect((screen.getByLabelText('ID, name or email') as HTMLInputElement).value).toBe('mia');
  });

  it('opens an account from its address: members, a recorded read, the screen key', async () => {
    const api = startConsole(
      { [accountId]: () => ({ body: account }) },
      `/people/accounts?account=${account.id}`,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'A-SEED01' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('This view is recorded in the audit log.');
    expect(screen.getByText('Max Member')).toBeTruthy();
    expect(screen.getByText('mia@example.test')).toBeTruthy();
    expect(api.calls.find((c) => c.key === accountId)?.headers['x-ape-screen']).toBe(
      'people.accounts',
    );
    // No profiles feature, no profiles: nothing asked, nothing shown.
    expect(screen.queryByRole('heading', { name: 'Profiles' })).toBeNull();
    expect(api.calls.some((c) => c.key === 'GET /v1/admin/profiles')).toBe(false);
  });

  it('shows the account’s profiles when the product has them, and opens one', async () => {
    startConsole(
      {
        [accountId]: () => ({ body: account }),
        'GET /v1/admin/profiles': () => page([row(profile)]),
        [profileId(profile)]: () => ({ body: profile }),
      },
      `/people/accounts?account=${account.id}`,
      { features: ['profiles'] },
    );
    expect(await screen.findByRole('heading', { name: 'Profiles' })).toBeTruthy();
    fireEvent.click(await screen.findByText('L-SEED01'));
    expect(query('accountId')).toBe(account.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'L-SEED01' })).toBeTruthy();
    expect(window.location.pathname).toBe('/people/profiles');
  });

  it('shows the account’s open inbox items, and a click opens one in the Inbox', async () => {
    const api = startConsole(
      {
        ...operators,
        [accountId]: () => ({ body: account }),
        'GET /v1/admin/inbox': () => page([inboxRow(support), inboxRow(slow)]),
        [`GET /v1/admin/inbox/${support.id}`]: () => ({ body: support }),
      },
      `/people/accounts?account=${account.id}`,
    );
    const inbox = within(
      await screen.findByRole('table', { name: 'Open inbox items about this account' }),
    );
    expect(inbox.getByText('IN-SUP001')).toBeTruthy();
    expect(inbox.getByText('Cannot sign in')).toBeTruthy();
    expect(inbox.getByText('High')).toBeTruthy();
    expect(inbox.getByText('Slow to load')).toBeTruthy();
    expect(inbox.getAllByText('support')).toHaveLength(2);
    // Only this account's open items are asked for.
    expect(query('accountId')).toBe(account.id);
    expect(query('status')).toBe('open');
    expect(api.calls.filter((c) => c.key === 'GET /v1/admin/inbox')).toHaveLength(1);

    fireEvent.click(inbox.getByText('IN-SUP001'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Cannot sign in' })).toBeTruthy();
    expect(window.location.pathname).toBe('/inbox/reviews');
    expect(window.location.search).toBe(`?item=${support.id}`);
  });

  it('says nothing is waiting, and shows a failing inbox without hiding the account', async () => {
    startConsole(
      { [accountId]: () => ({ body: account }), 'GET /v1/admin/inbox': () => page([]) },
      `/people/accounts?account=${account.id}`,
    );
    expect(await screen.findByText('Nothing is waiting on this account.')).toBeTruthy();
    cleanup();

    startConsole(
      { [accountId]: () => ({ body: account }), 'GET /v1/admin/inbox': () => notFound },
      `/people/accounts?account=${account.id}`,
    );
    expect(await screen.findByText('Max Member')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
  });

  it('says so when the account is not there, and tries again', async () => {
    let found = false;
    startConsole(
      { [accountId]: () => (found ? { body: account } : notFound) },
      `/people/accounts?account=${account.id}`,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    found = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Max Member')).toBeTruthy();
  });

  it('shows the list failing, and loading before it', async () => {
    startConsole({ 'GET /v1/admin/accounts': () => notFound }, '/people/accounts');
    expect(screen.getByRole('status')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('adds the product’s tabs, and keeps the open tab in the address', async () => {
    startConsole(
      { [accountId]: () => ({ body: account }) },
      `/people/accounts?account=${account.id}`,
      { people },
    );
    fireEvent.click(await screen.findByRole('tab', { name: 'Name' }));
    expect(await screen.findByText(`Notes of ${account.id}`)).toBeTruthy();
    expect(window.location.search).toContain('tab=notes');
    expect(screen.queryByText('Max Member')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(await screen.findByText('Max Member')).toBeTruthy();
    expect(window.location.search).not.toContain('tab=');
  });

  it('adds BuffCore’s tabs after the product’s: Privacy and Messages always, Devices and Consent with their features', async () => {
    startConsole(
      { [accountId]: () => ({ body: account }) },
      `/people/accounts?account=${account.id}`,
      { people },
    );
    const names = async () => (await screen.findAllByRole('tab')).map((tab) => tab.textContent);
    expect(await names()).toEqual(['Details', 'Name', 'Privacy', 'Messages']);
    fireEvent.click(screen.getByRole('tab', { name: 'Privacy' }));
    expect(await screen.findByText(/Export or delete this account/)).toBeTruthy();
    expect(window.location.search).toContain('tab=privacy');
    cleanup();

    startConsole(
      { [accountId]: () => ({ body: account }) },
      `/people/accounts?account=${account.id}&tab=devices`,
      { features: ['profiles', 'devices', 'consent'] },
    );
    expect(await screen.findByText(/Devices a member set up in profile mode/)).toBeTruthy();
    expect(await names()).toEqual(['Details', 'Devices', 'Consent', 'Privacy', 'Messages']);
  });

  it('pages the list', async () => {
    startConsole(
      {
        'GET /v1/admin/accounts': () =>
          urls.at(-1)?.includes('cursor=')
            ? page([{ ...accountRow, id: 'x', displayId: 'A-SEED02' }])
            : page([accountRow], 'next'),
      },
      '/people/accounts',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('A-SEED02')).toBeTruthy();
    expect(screen.getByText('A-SEED01')).toBeTruthy();
  });
});

describe('People › Profiles', () => {
  const profiles = {
    'GET /v1/admin/profiles': () =>
      page(query('test') === 'only' ? [row(testProfile)] : [row(profile), row(testProfile)]),
    [profileId(profile)]: () => ({ body: profile }),
    [profileId(testProfile)]: () => ({ body: testProfile }),
  };

  it('is in the rail only when the product turned profiles on', async () => {
    startConsole({ 'GET /v1/admin/accounts': () => page([]) }, '/people/accounts');
    const rail = await screen.findByRole('navigation', { name: 'Console' });
    expect(rail.textContent).toContain('People');
    expect(rail.textContent).toContain('Accounts');
    expect(rail.textContent).not.toContain('Profiles');
  });

  it('lists profiles, filters test profiles and searches', async () => {
    const api = startConsole(profiles, '/people/profiles', { features: ['profiles'] });
    const rail = await screen.findByRole('navigation', { name: 'Console' });
    expect(rail.textContent).toContain('Profiles');
    expect(await screen.findByText('Zoe Learner')).toBeTruthy();
    expect(screen.getByText('Tess Tester')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
    expect(api.calls.find((c) => c.key === 'GET /v1/admin/profiles')?.headers['x-ape-screen']).toBe(
      'people.profiles',
    );

    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'only' } });
    await waitFor(() => expect(screen.queryByText('Zoe Learner')).toBeNull());
    expect(query('test')).toBe('only');
    expect(window.location.search).toContain('test=only');

    fireEvent.change(screen.getByLabelText('Name or ID'), { target: { value: 'tess' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(query('q')).toBe('tess'));
    expect(query('test')).toBe('only');
  });

  it('opens a profile: a recorded read, settings, the Test badge, and its account', async () => {
    const api = startConsole(
      { ...profiles, [accountId]: () => ({ body: account }) },
      `/people/profiles?profile=${profile.id}`,
      { features: ['profiles'] },
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'L-SEED01' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('This view is recorded in the audit log.');
    expect(screen.getByText('owl')).toBeTruthy();
    expect(api.calls.find((c) => c.key === profileId(profile))?.headers['x-ape-screen']).toBe(
      'people.profiles',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'A-SEED01' })).toBeTruthy();
    expect(window.location.pathname).toBe('/people/accounts');
  });

  it('marks a test profile', async () => {
    startConsole(profiles, `/people/profiles?profile=${testProfile.id}`, {
      features: ['profiles'],
    });
    expect(await screen.findByText('Test')).toBeTruthy();
    expect(screen.getByText('None (test profile)')).toBeTruthy();
  });

  it('adds the product’s profile tabs', async () => {
    startConsole(profiles, `/people/profiles?profile=${profile.id}&tab=notes`, {
      features: ['profiles'],
      people,
    });
    expect(await screen.findByText(`Notes of ${profile.id}`)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Name', selected: true })).toBeTruthy();
  });

  it('says so when the profile is not there', async () => {
    startConsole(
      { [profileId(profile)]: () => notFound },
      `/people/profiles?profile=${profile.id}`,
      {
        features: ['profiles'],
      },
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
  });

  it('creates a test profile: a sheet, a confirmation that says what changes, then the list refreshes', async () => {
    let created = 0;
    const api = startConsole(
      {
        ...profiles,
        'POST /v1/admin/profiles/test': (body) => {
          created += 1;
          return {
            status: 201,
            body: { ...testProfile, displayName: (body as { displayName: string }).displayName },
          };
        },
      },
      '/people/profiles',
      { features: ['profiles'] },
    );
    await screen.findByText('Zoe Learner');
    fireEvent.click(screen.getByRole('button', { name: 'New test profile' }));
    const sheet = screen.getByRole('dialog', { name: 'New test profile' });
    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: ' Nova Test ' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));

    const confirm = await screen.findByRole('dialog', {
      name: 'Create the test profile “Nova Test”',
    });
    expect(confirm.textContent).toContain('A test profile named “Nova Test” is added to Profiles.');
    expect(confirm.textContent).toContain('It belongs to no account and is marked Test.');
    expect(confirm.textContent).toContain('Test profiles can’t be deleted yet.');
    expect(confirm.textContent).toContain('Recorded in the audit log.');
    expect(created).toBe(0);

    const lists = () => api.calls.filter((c) => c.key === 'GET /v1/admin/profiles').length;
    const before = lists();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Create test profile' }));
    expect(await screen.findByText('Test profile created.')).toBeTruthy();
    expect(created).toBe(1);
    expect(api.calls.find((c) => c.key === 'POST /v1/admin/profiles/test')?.body).toEqual({
      displayName: 'Nova Test',
    });
    await waitFor(() => expect(lists()).toBeGreaterThan(before));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cancelling the confirmation creates nothing; a refused create says why and stays open', async () => {
    let refuse = true;
    const api = startConsole(
      {
        ...profiles,
        'POST /v1/admin/profiles/test': () =>
          refuse
            ? { status: 403, body: { code: 'forbidden', messageKey: 'core.errors.forbidden' } }
            : { body: testProfile },
      },
      '/people/profiles',
      { features: ['profiles'] },
    );
    await screen.findByText('Zoe Learner');
    const ask = () => {
      fireEvent.click(screen.getByRole('button', { name: 'New test profile' }));
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Nova' } });
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    };
    ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.calls.some((c) => c.key === 'POST /v1/admin/profiles/test')).toBe(false);

    ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Create test profile' }));
    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByRole('alert')).textContent).toContain('have access');
    refuse = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create test profile' }));
    expect(await screen.findByText('Test profile created.')).toBeTruthy();
  });
});

describe('People in other languages', () => {
  it('speaks Spanish', async () => {
    localStorage.setItem('ape.admin.locale', 'es');
    startConsole({ 'GET /v1/admin/accounts': () => page([accountRow]) }, '/people/accounts');
    expect(await screen.findByRole('heading', { level: 1, name: 'Cuentas' })).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Cuentas' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Consola' }).textContent).toContain('Personas');
    cleanup();

    startConsole(
      {
        [accountId]: () => ({ body: account }),
        'GET /v1/admin/inbox': () => page([inboxRow(support)]),
      },
      `/people/accounts?account=${account.id}`,
    );
    expect(
      await screen.findByRole('table', {
        name: 'Elementos abiertos de la bandeja sobre esta cuenta',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Elementos abiertos de la bandeja' })).toBeTruthy();
  });

  it('en-XA leaves no plain English on any People screen', async () => {
    localStorage.setItem('ape.admin.locale', 'en-XA');
    const data = [
      'playground',
      'Olivia Owner',
      'owner@example.test',
      'English',
      'español',
      // The console's languages, each named in its own words.
      ...CONSOLE_LANGUAGES.map(
        (code) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
      ),
      'Spanish',
      'A-SEED01',
      'L-SEED01',
      'L-TEST01',
      'Zoe Learner',
      'Tess Tester',
      'Mia Member',
      'Max Member',
      'mia@example.test',
      'max@example.test',
      'caregiver',
      'America/New_York',
      'avatar',
      'owl',
      'minutes',
      'tags',
      'Notes of',
      account.id,
      support.displayId,
      support.subject,
      support.kind,
      ...[account, profile, testProfile, support].map((x) => formatDateTime('en-XA', x.createdAt)),
    ];
    const handlers = {
      'GET /v1/admin/accounts': () => page([accountRow]),
      'GET /v1/admin/inbox': () => page([inboxRow(support)]),
      [accountId]: () => ({ body: account }),
      'GET /v1/admin/profiles': () => page([row(profile), row(testProfile)]),
      [profileId(profile)]: () => ({ body: profile }),
    };
    const options = { features: ['profiles'], people };
    const screens = [
      ['/people/accounts', 'A-SEED01'],
      [`/people/accounts?account=${account.id}`, 'Max Member'],
      [`/people/accounts?account=${account.id}&tab=notes`, `Notes of ${account.id}`],
      ['/people/profiles', 'Tess Tester'],
      [`/people/profiles?profile=${profile.id}`, 'owl'],
    ] as const;
    for (const [path, ready] of screens) {
      startConsole(handlers, path, options);
      await screen.findAllByText(ready);
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
      expect(plainEnglish(document.body, data)).toEqual([]);
      cleanup();
    }
  });
});
