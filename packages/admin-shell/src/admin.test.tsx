import { CONSOLE_LANGUAGES, checkCatalogs } from '@buffcore/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createAdmin } from './admin.tsx';
import { useAdmin } from './admin-context.ts';
import { TopBar } from './components/AdminFrame.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { Page } from './components/Page.tsx';
import { defineAdminExtension, withExtensions } from './extensions.ts';
import { adminCatalog } from './i18n/index.ts';
import { OperatorsView } from './screens/operators/OperatorsView.tsx';
import { NotOperatorView } from './screens/sign-in/NotOperatorView.tsx';
import { SignInView } from './screens/sign-in/SignInView.tsx';
import { TwoFactorSetupView } from './screens/sign-in/TwoFactorSetupView.tsx';
import {
  fakeFetch,
  type Handlers,
  owner,
  plainEnglish,
  product,
  renderIn,
} from './test/helpers.tsx';

const empty = () => ({ body: { items: [], nextCursor: null } });
const noErrors = { 'GET /v1/admin/errors': empty };
const noAccounts = { 'GET /v1/admin/accounts': empty };

/** Most tests open the console on Errors; the console itself opens on People (the first screen). */
function start(
  handlers: Handlers,
  options: Partial<Parameters<typeof createAdmin>[0]> = {},
  path = '/operations/errors',
) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch(handlers);
  const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch, ...options });
  render(<Admin />);
  return api;
}

describe('createAdmin: sign-in', () => {
  it('signs in with a password, then the authenticator code, and opens the console', async () => {
    let signedIn = false;
    const api = start(
      {
        'GET /v1/me': () =>
          signedIn
            ? { body: owner }
            : {
                status: 401,
                body: { code: 'unauthenticated', messageKey: 'core.errors.unauthenticated' },
              },
        'POST /v1/auth/sign-in/email': (body) =>
          (body as { password: string }).password === 'right-password'
            ? { body: { twoFactorRedirect: true } }
            : {
                status: 401,
                body: { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' },
              },
        'POST /v1/auth/two-factor/verify-totp': (body) => {
          if ((body as { code: string }).code !== '123456')
            return { status: 401, body: { code: 'INVALID_CODE' } };
          signedIn = true;
          return { body: { token: 't' } };
        },
        ...noAccounts,
      },
      {},
      '/',
    );

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'owner@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain('don’t match');

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'right-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const code = await screen.findByLabelText('Code');
    fireEvent.change(code, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect((await screen.findByRole('alert')).textContent).toContain('That code didn’t work');

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));

    // The console opens on the first screen the operator may use: the Owner's is the Overview.
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(rail.textContent).toContain('Operators and roles');
    expect(within(rail).getAllByRole('button')[0]?.textContent).toBe('Overview');
    fireEvent.click(within(rail).getByRole('button', { name: /Accounts/ }));
    expect(await screen.findByText('No accounts yet.')).toBeTruthy();
    // Screen reads carry the screen key for the audit log.
    const list = api.calls.find((c) => c.key === 'GET /v1/admin/accounts');
    expect(list?.headers['x-ape-screen']).toBe('people.accounts');
  });

  it('sets up two-step sign-in for an operator who has none', async () => {
    let enabled = false;
    start({
      'GET /v1/me': () => ({
        body: enabled
          ? owner
          : {
              ...owner,
              user: { ...owner.user, twoFactorEnabled: false },
              operator: { roles: ['owner'], needsTwoFactor: true },
            },
      }),
      'POST /v1/auth/two-factor/enable': () => ({
        body: {
          totpURI:
            'otpauth://totp/playground:owner%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=playground',
          backupCodes: ['aaaaa-11111'],
        },
      }),
      'POST /v1/auth/two-factor/verify-totp': () => {
        enabled = true;
        return { body: { token: 't' } };
      },
      ...noErrors,
    });
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    expect(screen.getByRole('img', { name: /QR code/ }).getAttribute('src')).toMatch(
      /^data:image\/png/,
    );
    expect(screen.getByText('aaaaa-11111')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-step sign-in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Errors' })).toBeTruthy();
  });

  it('tells a member who is not an operator, and signs them out', async () => {
    let signedOut = false;
    start({
      'GET /v1/me': () =>
        signedOut
          ? {
              status: 401,
              body: { code: 'unauthenticated', messageKey: 'core.errors.unauthenticated' },
            }
          : { body: { ...owner, operator: null } },
      'POST /v1/auth/sign-out': () => {
        signedOut = true;
        return { body: { success: true } };
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByRole('heading', { name: 'Sign in to the admin console' }),
    ).toBeTruthy();
  });
});

describe('createAdmin: the console', () => {
  it('shows out-of-role screens disabled with the reason, and opens the first allowed one', async () => {
    const Notes = () => (
      <Page>
        <p>Notes screen</p>
      </Page>
    );
    start(
      {
        'GET /v1/me': () => ({
          body: { ...owner, operator: { roles: ['support'], needsTwoFactor: false } },
        }),
      },
      {
        catalogs: [
          {
            en: { 'p.section': 'Playground', 'p.notes': 'Notes', 'admin.roles.support': 'Support' },
          },
        ],
        sections: [
          {
            key: 'playground',
            label: 'p.section',
            items: [
              {
                key: 'notes',
                path: '/playground/notes',
                label: 'p.notes',
                roles: ['support'],
                audit: true,
                screen: Notes,
              },
            ],
          },
        ],
      },
      '/',
    );
    expect(await screen.findByText('Notes screen')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('This view is recorded in the audit log.');
    const operators = screen.getByRole('button', { name: /Operators and roles/ });
    expect(operators.getAttribute('aria-disabled')).toBe('true');
    expect(operators.getAttribute('title')).toContain('It needs the Owner role.');
  });

  it('shows AI › Profiles and Usage and costs with ai, and Content › Runs only with generation', async () => {
    start(
      { 'GET /v1/me': () => ({ body: owner }) },
      { product: { ...product, features: ['ai'] } },
      '/ai/profiles',
    );
    expect(await screen.findByRole('heading', { name: 'Profiles' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(within(rail).getByRole('button', { name: /Usage and costs/ })).toBeTruthy();
    expect(within(rail).queryByRole('button', { name: /Runs/ })).toBeNull();
    cleanup();

    start(
      { 'GET /v1/me': () => ({ body: owner }) },
      { product: { ...product, features: ['ai', 'generation'] } },
      '/content/runs',
    );
    expect(await screen.findByRole('button', { name: 'Start a run' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Runs' })).toBeTruthy();
  });

  it("shows v0.6's screens: the core's always, the rest with their features", async () => {
    const me = { 'GET /v1/me': () => ({ body: owner }) };
    const railNames = () =>
      within(screen.getByRole('navigation', { name: 'Console' }))
        .getAllByRole('button')
        .map((b) => b.textContent);
    start(me, {}, '/content/translations');
    expect(await screen.findByRole('heading', { level: 1, name: 'Translations' })).toBeTruthy();
    for (const name of ['Support', 'Alerts', 'Translations', 'Status']) {
      expect(railNames()).toContain(name);
    }
    for (const name of ['AI drafts', 'Analytics', 'Dials', 'Playbooks', 'API keys']) {
      expect(railNames()).not.toContain(name);
    }
    cleanup();

    const v06 = ['ai', 'automation', 'analytics', 'mcp-server'];
    const places = [
      // Built (S20, S21): their own reads, here unanswered.
      ['/content/translations', null, 'Translations'],
      ['/analytics', null, 'Analytics'],
      ['/automation/rules', null, 'Rules'],
      ['/automation/approvals', null, 'Approvals'],
      ['/operations/jobs', null, 'Failed jobs'],
      ['/automation/playbooks', null, 'Playbooks'],
      ['/operations/status', null, 'Status'],
      ['/admin/api-keys', null, 'API keys'],
    ] as const;
    for (const [path, text, heading] of places) {
      start(me, { product: { ...product, features: v06 } }, path);
      if (text) expect(await screen.findByText(text)).toBeTruthy();
      expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
      // A screen on its own (the Overview, Analytics) has no section, so no crumbs.
      const crumbs = screen.queryByRole('navigation', { name: 'Where you are' });
      expect(Boolean(crumbs)).toBe(path !== '/analytics');
      cleanup();
    }
  });

  it('shows Admin › Services to the Owner', async () => {
    start(
      {
        'GET /v1/me': () => ({ body: owner }),
        'GET /v1/admin/services': () => ({ body: { items: [], noneOn: 'files' } }),
      },
      {},
      '/admin/services',
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Services' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(within(rail).getByRole('button', { name: /Services/ })).toBeTruthy();
  });

  it('gives product screens the app URL, content kinds and People tabs, empty by default', async () => {
    let seen: ReturnType<typeof useAdmin> | undefined;
    const Probe = () => {
      seen = useAdmin();
      return (
        <Page>
          <p>Probe screen</p>
        </Page>
      );
    };
    const sections = [
      {
        key: 'p',
        label: 'p.section',
        items: [{ key: 'probe', path: '/p/probe' as const, label: 'p.section', screen: Probe }],
      },
    ];
    const catalogs = [{ en: { 'p.section': 'Probe', 'p.tip': 'Tip', 'p.notes': 'Notes' } }];
    const me = { 'GET /v1/me': () => ({ body: owner }) };

    start(me, { sections, catalogs }, '/p/probe');
    await screen.findByText('Probe screen');
    expect(seen).toMatchObject({
      contentKinds: {},
      people: { accountTabs: [], profileTabs: [] },
      inboxKinds: {},
      overview: [],
    });
    expect(seen?.appUrl).toBeUndefined();
    cleanup();

    const Tab = ({ id }: { id: string }) => <p>{id}</p>;
    start(
      me,
      {
        sections,
        catalogs,
        appUrl: 'http://app.test',
        contentKinds: { tip: { label: 'p.tip' } },
        people: { accountTabs: [{ key: 'notes', label: 'p.notes', screen: Tab }] },
        inboxKinds: { flag: { Panel: () => <p>moment</p> } },
        overview: [{ key: 'learning', title: 'p.notes', Panel: () => <p>learning</p> }],
      },
      '/p/probe',
    );
    await screen.findByText('Probe screen');
    expect(Object.keys(seen?.inboxKinds ?? {})).toEqual(['flag']);
    expect(seen?.overview.map((panel) => panel.key)).toEqual(['learning']);
    expect(seen?.appUrl).toBe('http://app.test');
    expect(seen?.contentKinds.tip?.label).toBe('p.tip');
    expect(seen?.people.accountTabs.map((tab) => tab.key)).toEqual(['notes']);
    expect(seen?.people.profileTabs).toEqual([]);
  });

  it("shows an extension's section after the product's, in its own words", async () => {
    const Inbox = () => (
      <Page>
        <p>Box screen</p>
      </Page>
    );
    const box = defineAdminExtension({
      key: 'box',
      sections: [
        {
          key: 'box',
          label: 'box.rail',
          items: [{ key: 'all', path: '/ext/box', label: 'box.rail', screen: Inbox }],
        },
      ],
      catalog: { en: { 'box.rail': 'Boxes' } },
    });
    const sections = [
      {
        key: 'p',
        label: 'p.section',
        items: [{ key: 'a', path: '/p/a' as const, label: 'p.section', screen: Inbox }],
      },
    ];
    start(
      { 'GET /v1/me': () => ({ body: owner }) },
      { sections, catalogs: [{ en: { 'p.section': 'Mine' } }], extensions: [box] },
      '/ext/box',
    );
    await screen.findByText('Box screen');
    const rail = within(screen.getByRole('navigation', { name: 'Console' }));
    const labels = rail.getAllByRole('button').map((b) => b.textContent ?? '');
    expect(labels.findIndex((l) => l.includes('Boxes'))).toBeGreaterThan(
      labels.findIndex((l) => l.includes('Mine')),
    );
  });

  it('refuses an extension section another gives, or one named without its key', () => {
    const screenOf = () => null;
    const at = (key: string, path: `/${string}`, catalog = {}) =>
      defineAdminExtension({
        key: 'box',
        sections: [{ key, items: [{ key: 'a', path, label: 'box.a', screen: screenOf }] }],
        catalog: { en: catalog },
      });
    const product = [{ key: 'box', items: [] }];
    expect(() => withExtensions(product, [at('box', '/ext/box')])).toThrow(
      'Admin extension "box": section "box" is given by the product too: rename one.',
    );
    expect(() => withExtensions([], [at('crates', '/crates', { 'crates.a': 'A' })])).toThrow(
      'Admin extension "box": section "crates" must start with "box".\nAdmin extension "box": screen /crates must be under /ext/box.\nAdmin extension "box": strings crates.a must start with "box.".',
    );
    expect(withExtensions([], [at('box-more', '/ext/box/more')]).sections).toHaveLength(1);
  });

  it('reports uncaught errors and unhandled rejections to the API', async () => {
    const api = start({
      'GET /v1/me': () => ({ body: owner }),
      'POST /v1/errors': () => ({ body: { ok: true } }),
      ...noErrors,
    });
    await screen.findByRole('heading', { level: 1, name: 'Errors' });
    act(() => {
      window.dispatchEvent(new ErrorEvent('error', { error: new Error('boom'), message: 'boom' }));
    });
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/errors')).toBe(true));
    const report = api.calls.find((c) => c.key === 'POST /v1/errors')?.body as Record<
      string,
      string
    >;
    expect(report).toMatchObject({
      source: 'admin',
      type: 'Error',
      message: 'boom',
      where: 'operations.errors',
    });
  });

  it('saves the operator’s mode and applies it to the page', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors });
    fireEvent.click(await screen.findByRole('button', { name: /Olivia Owner/ }));
    fireEvent.change(screen.getByLabelText('Display'), { target: { value: 'dark' } });
    expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    expect(localStorage.getItem('ape.admin.mode')).toBe('dark');
    fireEvent.change(screen.getByLabelText('Display'), { target: { value: 'system' } });
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
    expect(localStorage.getItem('ape.admin.mode')).toBe('system');
  });

  it('flips light and dark from the top bar', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors });
    await screen.findByRole('heading', { level: 1, name: 'Errors' });
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    expect(localStorage.getItem('ape.admin.mode')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
  });

  it('opens dark when the product asks for it, until the operator chooses', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors }, { mode: 'dark' });
    await screen.findByRole('heading', { level: 1, name: 'Errors' });
    expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
  });

  it('switches theme in development; production has no builder switches', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors });
    const theme = await screen.findByLabelText('Theme');
    fireEvent.change(theme, { target: { value: 'soft' } });
    expect(document.querySelector('style')?.textContent).toContain('--font-body: "Nunito"');
  });

  it('has no theme or language switch in production', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors }, { environment: 'production' });
    await screen.findByRole('heading', { level: 1, name: 'Errors' });
    expect(screen.queryByLabelText('Theme')).toBeNull();
    expect(screen.getByText('Production')).toBeTruthy();
  });
});

describe('every language', () => {
  it('the Spanish catalog is complete and its placeholders match', () => {
    expect(checkCatalogs(adminCatalog.en, { es: adminCatalog.es ?? {} })).toEqual([]);
  });

  it('ar-XB sets dir="rtl" on the page', async () => {
    localStorage.setItem('ape.admin.locale', 'ar-XB');
    start({
      'GET /v1/me': () => ({
        status: 401,
        body: { code: 'unauthenticated', messageKey: 'core.errors.unauthenticated' },
      }),
    });
    await screen.findAllByRole('button');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar-XB');
  });

  it('switching language in development updates the page and its direction', async () => {
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors });
    fireEvent.change(await screen.findByLabelText('Language'), { target: { value: 'es' } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Errores' })).toBeTruthy();
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem('ape.admin.locale')).toBe('es');
  });

  it('offers the nine languages, and a saved one reads in English until it arrives', async () => {
    localStorage.setItem('ape.admin.locale', 'ja');
    start({ 'GET /v1/me': () => ({ body: owner }), ...noErrors });
    const select = (await screen.findByLabelText('Language')) as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value);
    for (const code of CONSOLE_LANGUAGES) expect(values).toContain(code);
    expect(select.value).toBe('ja');
    // Japanese has no strings yet: every key reads in English, never as a key.
    expect(await screen.findByRole('heading', { level: 1, name: 'Errors' })).toBeTruthy();
    await waitFor(() => expect(document.documentElement.lang).toBe('ja'));
  });

  it('en-XA shows no plain English text in the sign-in, setup, frame, operators and confirm views', () => {
    const data = [
      'playground',
      'owner@example.test',
      'Olivia Owner',
      'JBSWY3DPEHPK3PXP',
      'aaaaa-11111',
      'support',
    ];
    const noop = () => undefined;
    const { container } = renderIn(
      <>
        <SignInView
          product="playground"
          env="development"
          step="password"
          onSignIn={noop}
          onVerify={noop}
          onBack={noop}
        />
        <SignInView
          product="playground"
          env="development"
          step="code"
          onSignIn={noop}
          onVerify={noop}
          onBack={noop}
        />
        <TwoFactorSetupView
          product="playground"
          env="production"
          step="scan"
          qr="data:,"
          secret="JBSWY3DPEHPK3PXP"
          backupCodes={['aaaaa-11111']}
          onStart={noop}
          onVerify={noop}
          onSignOut={noop}
        />
        <NotOperatorView
          product="playground"
          env="preview"
          email="owner@example.test"
          onSignOut={noop}
        />
        <TopBar product="playground" env="development" railCollapsed={false} onToggleRail={noop} />
        <OperatorsView
          operators={[
            {
              userId: owner.user.id,
              name: 'Olivia Owner',
              email: 'owner@example.test',
              roles: ['owner', 'support'],
              status: 'active',
              twoFactorEnabled: false,
              lastActiveAt: null,
            },
          ]}
          availableRoles={['owner', 'support']}
          selfId={owner.user.id}
          selectedId={owner.user.id}
          onSelect={noop}
          onSaveRoles={noop}
          onSetStatus={noop}
        />
        <ConfirmDialog title="—" changes={[]} ok="—" undo="—" onOk={noop} onCancel={noop} />
      </>,
      'en-XA',
    );
    expect(plainEnglish(container, data)).toEqual([]);
  });

  it('en-XA shows no plain English text in the whole console', async () => {
    localStorage.setItem('ape.admin.locale', 'en-XA');
    start(
      { 'GET /v1/me': () => ({ body: owner }), ...noErrors },
      { product: { ...product, features: ['ai', 'generation'] } },
    );
    await screen.findByRole('navigation', { name: /Ç/ });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Olivia Owner/ }));
    // Language names are shown in their own language (endonyms), never translated.
    const endonyms = CONSOLE_LANGUAGES.map(
      (code) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
    );
    const data = ['playground', 'Olivia Owner', 'owner@example.test', ...endonyms];
    expect(plainEnglish(document.body, data)).toEqual([]);
  });
});

vi.mock('qrcode', async (load) => {
  // The real encoder works in jsdom; keep it, but make the test independent of canvas support.
  const real = (await load()) as { default: { toDataURL: (t: string) => Promise<string> } };
  return { default: { ...real.default, toDataURL: async () => 'data:image/png;base64,AAAA' } };
});
