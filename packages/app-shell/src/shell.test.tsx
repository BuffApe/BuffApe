import { route } from '@buffcore/contracts';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { themes } from '@buffcore/tokens';
import { DirectionProvider, Text } from '@buffcore/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Linking } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  createAppShell,
  defineAppExtension,
  SettingsScreen,
  SettingsView,
  SignInView,
  type SignInViewProps,
  shellCatalog,
  useAccountId,
  useAccountSwitch,
  useCan,
  useMe,
  useShell,
} from './index.ts';
import { configureThemes } from './themes.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

function renderView(props: Partial<SignInViewProps>, locale = 'en') {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  const handlers = { onSubmit: vi.fn(), onResend: vi.fn(), onBack: vi.fn() };
  render(
    <I18nProvider translator={translator}>
      <SignInView
        step="password"
        email=""
        password=""
        code=""
        onEmail={vi.fn()}
        onPassword={vi.fn()}
        onCode={vi.fn()}
        {...handlers}
        {...props}
      />
    </I18nProvider>,
  );
  return handlers;
}

describe('SignInView', () => {
  it('asks for email and password; Sign in waits until both are filled', () => {
    const { onSubmit } = renderView({ email: 'mia@example.test' });
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
    const submit = screen.getByRole('button', { name: 'Sign in' });
    expect(submit.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits when filled', () => {
    const { onSubmit } = renderView({ email: 'mia@example.test', password: 'secret-pass' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('shows an error as an alert', () => {
    renderView({ error: "That email and password don't match." });
    expect(screen.getByRole('alert').textContent).toContain("don't match");
  });

  it('the code step names the email, and can send a new code or go back', () => {
    const { onResend, onBack } = renderView({
      step: 'code',
      email: 'mia@example.test',
      code: '123456',
    });
    expect(screen.getByText(/mia@example\.test/)).toBeTruthy();
    expect(screen.getByLabelText('Code')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onResend).toHaveBeenCalledOnce();
    expect(onBack).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
  });

  it('offers an emailed code only when the product does, once the email is filled', () => {
    renderView({ email: '' });
    expect(screen.queryByRole('button', { name: 'Email me a code' })).toBeNull();
    cleanup();
    const onEmailCode = vi.fn();
    renderView({ email: 'mia@example.test', onEmailCode });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(onEmailCode).toHaveBeenCalledOnce();
  });

  it('the sign-in code step signs in', () => {
    const { onSubmit } = renderView({ step: 'sign-in-code', email: 'mia@example.test', code: '1' });
    expect(screen.getByText(/Enter it to sign in/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('speaks Spanish', () => {
    renderView({}, 'es');
    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeTruthy();
  });
});

const ME = {
  user: {
    id: '01928c6e-0000-7000-8000-000000000002',
    name: 'Mia Member',
    email: 'member@example.test',
    emailVerified: true,
    locale: 'en',
    twoFactorEnabled: false,
  },
  operator: null,
  accounts: [],
};

/** A fake API: answers by "METHOD path" and records every call. */
function fakeApi(
  answers: Record<string, (body: unknown, headers: Headers) => { status?: number; body: unknown }>,
) {
  const calls: { key: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body, headers: init.headers as Record<string, string> });
    const answer = answers[key]?.(body, new Headers(init.headers)) ?? {
      body: { ok: true },
    };
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

describe('createAppShell', () => {
  it('switches the account used by screens and their queries', async () => {
    const [primary, second, partOnly] = ['a1', 'a2', 'a3'];
    let accounts = [
      { id: primary, displayId: 'Home', isPrimary: true, role: 'owner', can: ['queue.add_item'] },
      {
        id: second,
        displayId: 'Team',
        isPrimary: false,
        role: 'viewer',
        can: ['identity.list_rights'],
      },
      { id: partOnly, displayId: 'Part only', isPrimary: false, role: '' },
    ];
    const api = fakeApi({
      'GET /v1/me': () => ({ body: { ...ME, accounts } }),
      'GET /v1/account-test': (_body, headers) => ({
        body: headers.get('x-account-id') ?? primary,
      }),
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api', fetch: api.fetch },
      product: { name: 'account-test', locales: ['en'] },
    });
    const read = route({
      method: 'GET',
      path: '/v1/account-test',
      name: 'read',
      response: z.string(),
    });
    function Switch() {
      const { setAccountId } = useAccountSwitch();
      const accountId = useAccountId();
      const can = useCan();
      const { api: client, queryClient } = useShell();
      const result = useRoute(client, read, {});
      return (
        <>
          <span>{`${accountId}:${result.data ?? ''}`}</span>
          <span data-testid="rights">
            {String(can('queue.add_item'))},{String(can('identity.list_rights'))},
            {String(can('queue.unavailable'))}
          </span>
          <button type="button" onClick={() => setAccountId(second)}>
            Team
          </button>
          <button type="button" onClick={() => setAccountId(partOnly)}>
            Part only
          </button>
          <button type="button" onClick={() => setAccountId(undefined)}>
            Default
          </button>
          <button
            type="button"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ['GET', '/v1/me'] })}
          >
            Refresh accounts
          </button>
        </>
      );
    }
    render(
      <AppShell>
        <Switch />
      </AppShell>,
    );
    await screen.findByText('a1:a1');
    expect(screen.getByTestId('rights').textContent).toBe('true,false,false');
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    expect(screen.queryByText('a2:a1')).toBeNull();
    await screen.findByText('a2:a2');
    expect(screen.getByTestId('rights').textContent).toBe('false,true,false');
    fireEvent.click(screen.getByRole('button', { name: 'Part only' }));
    expect(screen.getByText('a2:a2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Default' }));
    await screen.findByText('a1:a1');
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    await screen.findByText('a2:a2');
    accounts = accounts.filter(({ id }) => id !== second);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh accounts' }));
    await screen.findByText('a1:a1');
    expect(screen.getByTestId('rights').textContent).toBe('true,false,false');
    expect(
      api.calls
        .filter(({ key }) => key === 'GET /v1/me')
        .every(({ headers }) => !headers['x-account-id']),
    ).toBe(true);
  });

  it('checks project rights against their account, part type and part ID', async () => {
    const home = 'a1';
    const team = 'a2';
    const part = { type: 'project', id: 'p1' };
    const accounts = [
      {
        id: home,
        displayId: 'Home',
        isPrimary: true,
        role: 'owner',
        can: ['projects.start_change', 'queue.restricted'],
        effectiveCan: {
          account: [],
          parts: [
            { part: { type: 'project', id: 'home-project' }, can: ['projects.start_change'] },
          ],
        },
      },
      {
        id: team,
        displayId: 'Team',
        isPrimary: false,
        role: '',
        partRights: [{ part, can: ['projects.go_live'] }],
      },
    ];
    const api = fakeApi({ 'GET /v1/me': () => ({ body: { ...ME, accounts } }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api', fetch: api.fetch },
      product: { name: 'rights-test', locales: ['en'] },
    });
    function Projects() {
      const can = useCan();
      const goLive = 'projects.go_live';
      const homeProject = { accountId: home, part: { ...part, id: 'home-project' } };
      const checks = {
        granted: can(goLive, { accountId: team, part }),
        sibling: can(goLive, { accountId: team, part: { ...part, id: 'p2' } }),
        otherType: can(goLive, { accountId: team, part: { ...part, type: 'note' } }),
        otherAccount: can(goLive, { accountId: home, part }),
        unknownAccount: can(goLive, { accountId: 'a3', part }),
        wholeAccount: can(goLive, { accountId: team }),
        ungranted: can('projects.start_change', { accountId: team, part }),
        inherited: can('projects.start_change', homeProject),
        wrongTypeForInherited: can('projects.start_change', {
          ...homeProject,
          part: { ...homeProject.part, type: 'note' },
        }),
        unlistedPart: can('projects.start_change', { accountId: home, part }),
        restricted: can('queue.restricted'),
      };
      return <span data-testid="project-rights">{JSON.stringify(checks)}</span>;
    }
    render(
      <AppShell>
        <Projects />
      </AppShell>,
    );
    const rights = await screen.findByTestId('project-rights');
    expect(JSON.parse(rights.textContent ?? '{}')).toEqual({
      granted: true,
      sibling: false,
      otherType: false,
      otherAccount: false,
      unknownAccount: false,
      wholeAccount: false,
      ungranted: false,
      inherited: true,
      wrongTypeForInherited: false,
      unlistedPart: false,
      restricted: false,
    });
  });

  it('signs in, then shows the app', async () => {
    let signedIn = false;
    const api = fakeApi({
      'GET /v1/me': () =>
        signedIn ? { body: ME } : { status: 401, body: { code: 'unauthenticated' } },
      'POST /v1/auth/sign-in/email': () => {
        signedIn = true;
        return { body: { token: 'session-token' } };
      },
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en', 'es'] },
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'member-dev-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/sign-in/email')?.body).toEqual({
      email: 'member@example.test',
      password: 'member-dev-password',
    });
  });

  it('staff signed in with no member account see that, never the app; Sign out ends it', async () => {
    let signedIn = true;
    const staff = { ...ME, operator: { roles: ['owner'], needsTwoFactor: false }, accounts: [] };
    const api = fakeApi({
      'GET /v1/me': () => (signedIn ? { body: staff } : { status: 401, body: {} }),
      'POST /v1/auth/sign-out': () => {
        signedIn = false;
        return { body: { success: true } };
      },
    });
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
      console: 'http://admin.test',
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    expect(await screen.findByText("You're signed in as staff")).toBeTruthy();
    expect(screen.queryByText('Inside the app')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the console' }));
    expect(open).toHaveBeenCalledWith('http://admin.test');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toContain('POST /v1/auth/sign-out');
    open.mockRestore();
  });

  it("the client signs calls to the product's named services, and refuses any other address", async () => {
    const api = fakeApi({});
    const shell = createAppShell({
      api: { baseUrl: 'http://api.test', services: ['http://speech.test'], fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    await shell.api.fetch('http://speech.test/v1/speech/tts', { method: 'POST' });
    expect(api.calls.map((c) => c.key)).toEqual(['POST /v1/speech/tts']);
    await expect(shell.api.fetch('http://elsewhere.test/v1/x')).rejects.toThrow('Not the API');
  });

  it('staff who are also members of an account see the app', async () => {
    const both = {
      ...ME,
      operator: { roles: ['owner'], needsTwoFactor: false },
      accounts: [
        {
          id: '01928c6e-0000-7000-8000-000000000003',
          displayId: 'A1',
          role: 'owner',
          isPrimary: true,
        },
      ],
    };
    const api = fakeApi({ 'GET /v1/me': () => ({ body: both }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    expect(await screen.findByText('Inside the app')).toBeTruthy();
  });

  it("speaks an extension's words in its screens, and refuses one named without its key", async () => {
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const box = defineAppExtension({ key: 'box', catalog: { en: { 'box.title': 'Boxes' } } });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
      extensions: [box],
    });
    const Title = () => <Text>{useT()('box.title')}</Text>;
    render(
      <AppShell>
        <Title />
      </AppShell>,
    );
    expect(await screen.findByText('Boxes')).toBeTruthy();
    const stray = defineAppExtension({ key: 'box', catalog: { en: { 'crates.title': 'Crates' } } });
    expect(() =>
      createAppShell({
        api: { baseUrl: 'http://api.test' },
        product: { name: 'test', locales: ['en'] },
        extensions: [stray],
      }),
    ).toThrow('App extension "box": strings crates.title must start with "box.".');
  });

  it('an unconfirmed email gets a code, then signs in', async () => {
    let verified = false;
    let signedIn = false;
    const api = fakeApi({
      'GET /v1/me': () => (signedIn ? { body: ME } : { status: 401, body: {} }),
      'POST /v1/auth/sign-in/email': () => {
        if (!verified) return { status: 403, body: { code: 'EMAIL_NOT_VERIFIED' } };
        signedIn = true;
        return { body: { token: 't' } };
      },
      'POST /v1/auth/email-otp/verify-email': (body) => {
        verified = (body as { otp: string }).otp === '123456';
        return verified
          ? { body: { status: true } }
          : { status: 400, body: { code: 'INVALID_OTP' } };
      },
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'new@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(
      await screen.findByText("That code didn't work. Check it, or send a new one."),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toContain('POST /v1/auth/email-otp/send-verification-otp');
  });

  it('signs in with an emailed code when the product offers it', async () => {
    let signedIn = false;
    const api = fakeApi({
      'GET /v1/me': () => (signedIn ? { body: ME } : { status: 401, body: {} }),
      'POST /v1/auth/sign-in/email-otp': (body) => {
        signedIn = (body as { otp: string }).otp === '654321';
        return signedIn ? { body: { token: 't' } } : { status: 400, body: { code: 'INVALID_OTP' } };
      },
    });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'], signIn: { methods: ['password', 'email-code'] } },
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    expect(
      api.calls.find((c) => c.key === 'POST /v1/auth/email-otp/send-verification-otp')?.body,
    ).toEqual({ email: 'member@example.test', type: 'sign-in' });
  });

  it('Settings: the language is saved on the person; the mode switches the theme', async () => {
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en', 'es'] },
    });
    render(
      <AppShell>
        <SettingsScreen />
      </AppShell>,
    );
    fireEvent.click(await screen.findByRole('radio', { name: /Español/ }));
    expect(await screen.findByRole('heading', { name: 'Configuración' })).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'PATCH /v1/me')?.body).toEqual({ locale: 'es' });

    fireEvent.click(screen.getByRole('radio', { name: /Oscuro/ }));
    expect(UnistylesRuntime.setTheme).toHaveBeenLastCalledWith('neutral-dark');

    fireEvent.click(screen.getByRole('radio', { name: 'Soft' }));
    expect(UnistylesRuntime.setTheme).toHaveBeenLastCalledWith('soft-dark');
  });

  it('Settings: no language section while the product offers one language', async () => {
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
      dev: true, // the pseudo-locales are offered too, and still no switch shows
    });
    render(
      <AppShell>
        <SettingsScreen />
      </AppShell>,
    );
    expect(await screen.findByRole('radio', { name: /Dark/ })).toBeTruthy();
    expect(screen.queryByText('Language')).toBeNull();
    expect(screen.queryByRole('radio', { name: /English/ })).toBeNull();
  });

  it.each([
    ['null', 'light'],
    ['{"mode":"dark"}', 'dark'],
  ])('opens with stored preferences %s and selects %s', async (preferences, mode) => {
    localStorage.setItem('test.prefs', preferences);
    vi.mocked(UnistylesRuntime.setTheme).mockClear();
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    try {
      render(
        <AppShell>
          <Text>Ready</Text>
        </AppShell>,
      );
      expect(await screen.findByText('Ready')).toBeTruthy();
      if (mode === 'dark') expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('neutral-dark');
      else expect(UnistylesRuntime.setTheme).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem('test.prefs');
    }
  });

  it('Settings signs out through the product’s sign-out when it passes one (push’s)', async () => {
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    const signOut = vi.fn(async () => undefined);
    render(
      <AppShell>
        <SettingsScreen signOut={signOut} />
      </AppShell>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(api.calls.some((c) => c.key === 'POST /v1/auth/sign-out')).toBe(false);
  });
});

describe('createAppShell in the embedded preview', () => {
  const TOKEN = 'pRev1ew_t0ken-abc';
  /** Everything this page keeps in storage, as one string. */
  const storage = () =>
    [localStorage, sessionStorage]
      .flatMap((s) => Array.from({ length: s.length }, (_, i) => s.getItem(s.key(i) ?? '')))
      .join(' ');
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
  afterEach(() => {
    window.name = '';
  });

  it('takes the token from the frame’s name, skips sign-in, shows the banner, sends no events', async () => {
    window.name = `ape-preview:${TOKEN}`;
    const profile = {
      id: '01928c6e-0000-7000-8000-0000000000a1',
      displayName: 'Preview Kid',
      locale: 'es',
      settings: { grade: 3 },
    };
    const api = fakeApi({ 'GET /v1/me': () => ({ body: { ...ME, preview: { profile } } }) });
    const { AppShell, track } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en', 'es'] },
    });
    // Taken once and cleared before anything rendered; it was never in the address.
    expect(window.name).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
    // The app reads the test profile the preview acts for from `me`.
    function Learner() {
      return <Text>Inside the app as {useMe().preview?.profile?.displayName}</Text>;
    }
    render(
      <AppShell>
        <Learner />
      </AppShell>,
    );
    expect(await screen.findByText('Inside the app as Preview Kid')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Preview. Nothing you change here is saved.',
    );
    expect(screen.queryByLabelText('Email')).toBeNull();

    // No `app_opened`, no product events, no error reports: only the preview's reads. (Twenty
    // events would otherwise go at once.)
    for (let i = 0; i < 20; i++) track('note_created', { titled: true });
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('boom') }));
    await settle();
    expect(api.calls.map((c) => c.key)).toEqual(['GET /v1/me']);
    expect(api.calls[0]?.headers['x-ape-preview']).toBe(TOKEN);
    expect(storage()).not.toContain(TOKEN);
  });

  it('says the preview has ended instead of asking to sign in', async () => {
    window.name = `ape-preview:${TOKEN}`;
    const ended = { code: 'preview_invalid', messageKey: 'content.errors.previewInvalid' };
    const api = fakeApi({ 'GET /v1/me': () => ({ status: 401, body: ended }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en', 'es'] },
    });
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    expect(
      await screen.findByText('This preview has ended. Open it again from the admin console.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(screen.queryByText('Inside the app')).toBeNull();
  });

  it('is off in a frame with any other name, or a token in the address', async () => {
    window.name = 'checkout';
    window.history.replaceState(null, '', `/?preview=${TOKEN}#preview=${TOKEN}`);
    const api = fakeApi({ 'GET /v1/me': () => ({ body: ME }) });
    const { AppShell } = createAppShell({
      api: { baseUrl: 'http://api.test', fetch: api.fetch },
      product: { name: 'test', locales: ['en'] },
    });
    window.history.replaceState(null, '', '/');
    expect(window.name).toBe('checkout');
    render(
      <AppShell>
        <Text>Inside the app</Text>
      </AppShell>,
    );
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    expect(screen.queryByText(/Preview\./)).toBeNull();
    expect(api.calls[0]?.headers['x-ape-preview']).toBeUndefined();
  });
});

describe('SettingsView', () => {
  it("offers the theme's own extra modes, labeled from the product's catalog", () => {
    const translator = createI18n({
      catalogs: [shellCatalog, { en: { 'shell.settings.mode.warm-reading': 'Warm reading' } }],
      locale: 'en',
    });
    const onMode = vi.fn();
    render(
      <I18nProvider translator={translator}>
        <SettingsView
          languages={[{ id: 'en', label: 'English' }]}
          locale="en"
          onLocale={vi.fn()}
          mode="system"
          onMode={onMode}
          modes={['light', 'dark', 'contrast', 'warm-reading']}
          email="mia@example.test"
          onSignOut={vi.fn()}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByText('Warm reading'));
    expect(onMode).toHaveBeenCalledWith('warm-reading');
  });

  it('shows the language choice only when there are two languages or more', () => {
    const translator = createI18n({ catalogs: [shellCatalog], locale: 'en' });
    const view = (languages: { id: string; label: string }[]) => (
      <I18nProvider translator={translator}>
        <SettingsView
          languages={languages}
          locale="en"
          onLocale={vi.fn()}
          mode="system"
          onMode={vi.fn()}
          email="mia@example.test"
          onSignOut={vi.fn()}
        />
      </I18nProvider>
    );
    const { rerender } = render(view([{ id: 'en', label: 'English' }]));
    expect(screen.queryByText('Language')).toBeNull();
    rerender(
      view([
        { id: 'en', label: 'English' },
        { id: 'es', label: 'Español' },
      ]),
    );
    expect(screen.getAllByText('Language').length).toBeGreaterThan(0);
  });

  it('Sign out is a 44 point touch target', () => {
    const translator = createI18n({ catalogs: [shellCatalog], locale: 'en' });
    render(
      <I18nProvider translator={translator}>
        <SettingsView
          languages={[{ id: 'en', label: 'English' }]}
          locale="en"
          onLocale={vi.fn()}
          mode="system"
          onMode={vi.fn()}
          email="mia@example.test"
          onSignOut={vi.fn()}
        />
      </I18nProvider>,
    );
    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(Number.parseFloat(button.style.minHeight)).toBeGreaterThanOrEqual(44);
    expect(Number.parseFloat(button.style.minWidth)).toBeGreaterThanOrEqual(44);
  });

  it('right-to-left: the title, headings and account row take the reading direction', () => {
    const translator = createI18n({ catalogs: [shellCatalog], locale: 'en' });
    const view = (
      <I18nProvider translator={translator}>
        <SettingsView
          languages={[
            { id: 'en', label: 'English' },
            { id: 'ar', label: 'العربية' },
          ]}
          locale="en"
          onLocale={vi.fn()}
          mode="system"
          onMode={vi.fn()}
          email="mia@example.test"
          onSignOut={vi.fn()}
        />
      </I18nProvider>
    );
    const words = ['Settings', 'Language', 'Display', 'Signed in as mia@example.test'];
    render(<DirectionProvider dir="rtl">{view}</DirectionProvider>);
    // Latin words, as in the ar-XB pseudo-locale: the browser would guess left-to-right.
    for (const word of words) expect(screen.getByText(word).getAttribute('dir')).toBe('rtl');
    cleanup();
    render(view);
    for (const word of words) expect(screen.getByText(word).getAttribute('dir')).toBe('ltr');
  });
});
