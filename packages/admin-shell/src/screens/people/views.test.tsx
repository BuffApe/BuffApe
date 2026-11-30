// The People views: props in, UI out. Loading, empty, error and full states; search; the product tab.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Banner } from '../../components/Banner.tsx';
import { Loading } from '../../components/states.tsx';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { account, accountRow, profile, row, testProfile } from '../../test/people.tsx';
import { AccountsView } from './AccountsView.tsx';
import { AccountView } from './AccountView.tsx';
import { NewTestProfileSheet } from './NewTestProfileSheet.tsx';
import { ProfilesView } from './ProfilesView.tsx';
import { ProfileView } from './ProfileView.tsx';

const noop = () => undefined;
const Tab = ({ id }: { id: string }) => <p>Product tab for {id}</p>;
const tabs = [{ key: 'notes', label: 'admin.people.field.name', screen: Tab }];

const accountsView = (props: Partial<Parameters<typeof AccountsView>[0]> = {}) => (
  <AccountsView accounts={[accountRow]} query="" onSearch={noop} onOpen={noop} {...props} />
);

describe('AccountsView', () => {
  it('lists accounts by display ID, kind, created date and member count; a row opens one', () => {
    const onOpen = vi.fn();
    renderIn(accountsView({ onOpen }));
    const list = screen.getByRole('table', { name: 'Accounts' });
    expect(within(list).getByText('A-SEED01')).toBeTruthy();
    expect(within(list).getByText('Standard')).toBeTruthy();
    expect(within(list).getByText('2')).toBeTruthy();
    fireEvent.click(within(list).getByText('A-SEED01'));
    expect(onOpen).toHaveBeenCalledWith(accountRow.id);
  });

  it('shows a product’s own word for an account kind, or the kind as it is', () => {
    renderIn(accountsView({ accounts: [{ ...accountRow, kind: 'household' }] }));
    expect(screen.getByText('household')).toBeTruthy();
  });

  it('says plainly when there are no accounts, and when a search finds none', () => {
    const { unmount } = renderIn(accountsView({ accounts: [] }));
    expect(screen.getByText('No accounts yet.')).toBeTruthy();
    unmount();
    renderIn(accountsView({ accounts: [], query: 'zed' }));
    expect(screen.getByText('No account matches “zed”.')).toBeTruthy();
  });

  it('shows loading and error in place of the list, under the search box', () => {
    const { unmount } = renderIn(accountsView({ state: <Loading /> }));
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('search', { name: 'Find an account' })).toBeTruthy();
    unmount();
    renderIn(accountsView({ state: <Banner tone="error">Nope</Banner> }));
    expect(screen.getByRole('alert').textContent).toBe('Nope');
  });

  it('searches on Enter, trimmed; Clear starts over and shows only while searching', () => {
    const onSearch = vi.fn();
    const { unmount } = renderIn(accountsView({ onSearch }));
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.change(screen.getByLabelText('ID, name or email'), { target: { value: ' mia ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(onSearch).toHaveBeenCalledWith('mia');
    unmount();

    renderIn(accountsView({ onSearch, query: 'mia' }));
    expect((screen.getByLabelText('ID, name or email') as HTMLInputElement).value).toBe('mia');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onSearch).toHaveBeenLastCalledWith('');
  });

  it('offers more only when there is more', () => {
    const onMore = vi.fn();
    const { unmount } = renderIn(accountsView({ onMore }));
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    unmount();
    renderIn(accountsView({ onMore, hasMore: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(onMore).toHaveBeenCalled();
  });
});

const accountView = (props: Partial<Parameters<typeof AccountView>[0]> = {}) => (
  <AccountView account={account} tabs={[]} tab={undefined} onTab={noop} {...props} />
);

describe('AccountView', () => {
  it('shows the account’s facts and its members with role and primary', () => {
    renderIn(accountView());
    expect(screen.getByText('America/New_York')).toBeTruthy();
    expect(screen.getByText('English')).toBeTruthy();
    const members = screen.getByRole('table', { name: 'Members of this account' });
    const mia = within(members).getByText('Mia Member').closest('[role=row]') as HTMLElement;
    expect(within(mia).getByText('mia@example.test')).toBeTruthy();
    expect(within(mia).getByText('Owner')).toBeTruthy();
    expect(within(mia).getByText('Primary')).toBeTruthy();
    const max = within(members).getByText('Max Member').closest('[role=row]') as HTMLElement;
    expect(within(max).getByText('caregiver')).toBeTruthy();
    expect(within(max).queryByText('Primary')).toBeNull();
    // Four cells, and a member who isn't the primary one has an empty fourth, not a "0".
    expect(
      within(max)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Max Member', 'max@example.test', 'caregiver', '']);
  });

  it('says what is not set', () => {
    renderIn(accountView({ account: { ...account, timeZone: null, defaultLocale: null } }));
    expect(screen.getAllByText('Not set')).toHaveLength(2);
  });

  it('shows the profiles section only when the container passes profiles', () => {
    const { unmount } = renderIn(accountView());
    expect(screen.queryByRole('heading', { name: 'Profiles' })).toBeNull();
    unmount();
    renderIn(accountView({ profiles: <p>Profiles go here</p> }));
    expect(screen.getByRole('heading', { name: 'Profiles' })).toBeTruthy();
    expect(screen.getByText('Profiles go here')).toBeTruthy();
  });

  it('shows the open inbox items section when the container passes it', () => {
    const { unmount } = renderIn(accountView());
    expect(screen.queryByRole('heading', { name: 'Open inbox items' })).toBeNull();
    unmount();
    renderIn(accountView({ inbox: <p>Items go here</p> }));
    expect(screen.getByRole('heading', { name: 'Open inbox items' })).toBeTruthy();
    expect(screen.getByText('Items go here')).toBeTruthy();
  });

  it('has no tabs when the product adds none', () => {
    renderIn(accountView());
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('adds the product’s tabs after Details; a tab gets the account’s ID', () => {
    const onTab = vi.fn();
    const { unmount } = renderIn(accountView({ tabs, onTab }));
    const row = screen.getByRole('tablist', { name: 'About this account' });
    expect(
      within(row)
        .getAllByRole('tab')
        .map((x) => x.textContent),
    ).toEqual(['Details', 'Name']);
    expect(screen.getByText('Mia Member')).toBeTruthy();
    fireEvent.click(within(row).getByRole('tab', { name: 'Name' }));
    expect(onTab).toHaveBeenCalledWith('notes');
    unmount();

    renderIn(accountView({ tabs, tab: 'notes', onTab }));
    expect(screen.getByText(`Product tab for ${account.id}`)).toBeTruthy();
    expect(screen.queryByText('Mia Member')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(onTab).toHaveBeenLastCalledWith(undefined);
  });
});

const profilesView = (props: Partial<Parameters<typeof ProfilesView>[0]> = {}) => (
  <ProfilesView
    profiles={[row(profile), row(testProfile)]}
    query=""
    test=""
    onSearch={noop}
    onTest={noop}
    onOpen={noop}
    {...props}
  />
);

describe('ProfilesView', () => {
  it('lists profiles with a Test badge on test profiles; a row opens one', () => {
    const onOpen = vi.fn();
    renderIn(profilesView({ onOpen }));
    const list = screen.getByRole('table', { name: 'Profiles' });
    const zoe = within(list).getByText('Zoe Learner').closest('[role=row]') as HTMLElement;
    expect(within(zoe).getByText('L-SEED01')).toBeTruthy();
    expect(within(zoe).getByText('Spanish')).toBeTruthy();
    expect(within(zoe).queryByText('Test')).toBeNull();
    const tess = within(list).getByText('Tess Tester').closest('[role=row]') as HTMLElement;
    expect(within(tess).getByText('Test')).toBeTruthy();
    fireEvent.click(within(tess).getByText('L-TEST01'));
    expect(onOpen).toHaveBeenCalledWith(testProfile.id);
  });

  it('filters test profiles and searches by name or ID', () => {
    const onTest = vi.fn();
    const onSearch = vi.fn();
    renderIn(profilesView({ onTest, onSearch }));
    const filter = screen.getByLabelText('Show');
    expect(
      within(filter)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All profiles', 'Test profiles only', 'Without test profiles']);
    fireEvent.change(filter, { target: { value: 'only' } });
    expect(onTest).toHaveBeenCalledWith('only');
    fireEvent.change(screen.getByLabelText('Name or ID'), { target: { value: 'L-TEST' } });
    fireEvent.submit(screen.getByRole('search', { name: 'Find a profile' }));
    expect(onSearch).toHaveBeenCalledWith('L-TEST');
  });

  it('says plainly when there are none, and when a search or filter finds none', () => {
    const { unmount } = renderIn(profilesView({ profiles: [] }));
    expect(screen.getByText('No profiles yet.')).toBeTruthy();
    unmount();
    renderIn(profilesView({ profiles: [], test: 'only' }));
    expect(screen.getByText('No profile matches.')).toBeTruthy();
  });

  it('shows loading in place of the list', () => {
    renderIn(profilesView({ state: <Loading /> }));
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

const profileView = (props: Partial<Parameters<typeof ProfileView>[0]> = {}) => (
  <ProfileView
    profile={profile}
    tabs={[]}
    tab={undefined}
    onTab={noop}
    onOpenAccount={noop}
    {...props}
  />
);

describe('ProfileView', () => {
  it('shows the profile’s facts and its settings as key and value', () => {
    const onOpenAccount = vi.fn();
    renderIn(profileView({ onOpenAccount }));
    expect(screen.getByText('L-SEED01')).toBeTruthy();
    expect(screen.getByText('Zoe Learner')).toBeTruthy();
    expect(screen.getByText('Spanish')).toBeTruthy();
    expect(screen.queryByText('Test')).toBeNull();
    // Strings as they are, everything else as JSON.
    const settings = screen.getByRole('heading', { name: 'Settings' }).parentElement as HTMLElement;
    expect(within(settings).getByText('avatar')).toBeTruthy();
    expect(within(settings).getByText('owl')).toBeTruthy();
    expect(within(settings).getByText('20')).toBeTruthy();
    expect(within(settings).getByText('["a","b"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    expect(onOpenAccount).toHaveBeenCalledWith(account.id);
  });

  it('marks a test profile, which has no account and no settings', () => {
    renderIn(profileView({ profile: testProfile }));
    expect(screen.getByText('Test')).toBeTruthy();
    expect(screen.getByText('None (test profile)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open account' })).toBeNull();
    expect(screen.getByText('No settings saved.')).toBeTruthy();
  });

  it('adds the product’s tabs; a tab gets the profile’s ID', () => {
    const onTab = vi.fn();
    const { unmount } = renderIn(profileView({ tabs, onTab }));
    fireEvent.click(screen.getByRole('tab', { name: 'Name' }));
    expect(onTab).toHaveBeenCalledWith('notes');
    unmount();
    renderIn(profileView({ tabs, tab: 'notes' }));
    expect(screen.getByText(`Product tab for ${profile.id}`)).toBeTruthy();
  });
});

describe('NewTestProfileSheet', () => {
  it('needs a name, then sends it trimmed', () => {
    const onSubmit = vi.fn();
    renderIn(<NewTestProfileSheet onCancel={noop} onSubmit={onSubmit} />);
    expect(screen.getByRole('dialog', { name: 'New test profile' })).toBeTruthy();
    expect(screen.getByText(/never a real person’s/)).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  ' } });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Tess Tester ' } });
    fireEvent.click(next);
    expect(onSubmit).toHaveBeenCalledWith('Tess Tester');
  });

  it('cancels', () => {
    const onCancel = vi.fn();
    renderIn(<NewTestProfileSheet onCancel={onCancel} onSubmit={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('People views in other languages', () => {
  const everything = (
    <>
      {accountsView()}
      {accountView({ tabs, profiles: <p>—</p> })}
      {profilesView()}
      {profileView({ tabs })}
      <NewTestProfileSheet onCancel={noop} onSubmit={noop} />
    </>
  );

  it('speaks Spanish', () => {
    renderIn(everything, 'es');
    expect(screen.getByRole('table', { name: 'Cuentas' })).toBeTruthy();
    expect(screen.getByRole('search', { name: 'Buscar una cuenta' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Miembros de esta cuenta' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Perfiles' })).toBeTruthy();
    expect(screen.getByLabelText('Mostrar')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Nuevo perfil de prueba' })).toBeTruthy();
    expect(screen.getAllByText('Estándar').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Propietario').length).toBeGreaterThan(0);
  });

  it('en-XA leaves no plain English: every label, heading and placeholder went through t()', () => {
    const data = [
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
      // Dates and language names come from Intl, which has no pseudo-language of its own.
      'Spanish',
      'English',
      ...[account, profile, testProfile].map((x) => formatDateTime('en-XA', x.createdAt)),
    ];
    const { container } = renderIn(everything, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
    // The pseudo-language lengthens text; the labels are still there to be read, not cut off.
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });

  it('ar-XB mirrors: the views use logical start and end only', () => {
    const { container } = renderIn(everything, 'ar-XB');
    const style = container.innerHTML;
    expect(style).not.toMatch(/(margin|padding|border)-(left|right)|text-align: (left|right)/);
  });
});
