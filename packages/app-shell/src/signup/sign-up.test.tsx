// Sign-up and sign-in wired (E2): the form to the code to done or the product's first screen,
// its refusals in the view's words, Apple and Google from the Owner's switches, a phone's
// one-time code, and the pause after wrong passwords.
import { createHash } from 'node:crypto';
import {
  finishProviderSignIn,
  getMe,
  getSignInOptions,
  type SignInOptions,
  signUp,
} from '@buffcore/contracts/identity';
import { themes } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refusal, routeApi } from '../../test/route-api.tsx';
import type { WelcomeProps } from '../context.ts';
import { createAppShell } from '../shell.tsx';
import { configureThemes } from '../themes.ts';

const browser = vi.hoisted(() => ({
  opened: [] as string[],
  cameBack: null as string | null,
  error: null as string | null,
}));
vi.mock('./browser', () => ({
  returnAddress: (product: string) => `${product}://`,
  openSignIn: async (url: string) => {
    browser.opened.push(url);
    return browser.cameBack;
  },
  takeReturnError: () => browser.error,
}));

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => {
  browser.opened = [];
  browser.cameBack = null;
  browser.error = null;
});
afterEach(cleanup);

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const VERIFY = 'POST /v1/auth/email-otp/verify-email';
const SIGN_IN = 'POST /v1/auth/sign-in/email';

/** Signed out until `signIn` answers; the options and auth paths answer as given. */
function setup(
  options: SignInOptions,
  raw: Record<string, () => Response> = {},
  routes: Parameters<typeof routeApi>[0] = [],
  welcome?: (props: WelcomeProps) => React.ReactNode,
) {
  let signedIn = false;
  const api = routeApi(
    [
      // A test's own answers first: the first route that matches answers.
      ...routes,
      [getMe, () => (signedIn ? { body: ME } : refusal(401, 'unauthenticated'))],
      [getSignInOptions, () => ({ body: options })],
      [signUp, () => ({ body: { ok: true, next: 'verify-email' } })],
    ],
    {
      [VERIFY]: json(200, { status: true }),
      [SIGN_IN]: () => {
        signedIn = true;
        return json(200, { token: 'session-token' })();
      },
      ...raw,
    },
  );
  // `slowMe()`: from then on, who is signed in is answered after a moment, as on a real network.
  let meDelay = 0;
  const fetch = (async (url: string, init: RequestInit) => {
    if (meDelay && String(url).endsWith('/v1/me'))
      await new Promise((resolve) => setTimeout(resolve, meDelay));
    return api.fetch(url, init);
  }) as typeof api.fetch;
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch },
    product: { name: 'test', locales: ['en', 'es'] },
    dev: true,
    ...(welcome ? { welcome } : {}),
  });
  render(
    <AppShell>
      <Text>Inside the app</Text>
    </AppShell>,
  );
  return { api, signIn: () => (signedIn = true), slowMe: () => (meDelay = 50) };
}

const NONE: SignInOptions = { providers: [], botCheck: null, leakedPasswords: 'refuse' };

async function fillSignUp() {
  fireEvent.click(await screen.findByRole('button', { name: 'New here? Create an account' }));
  type('Your name', 'Kai Moreno');
  type('Email', 'kai.moreno@example.test');
  type('Password', 'river-lantern-42');
}

describe('sign-up, wired', () => {
  it('creates the account, confirms the email with the code, and opens the app', async () => {
    const { api } = setup(NONE);
    await fillSignUp();
    fireEvent.click(button('Create account'));
    expect(
      await screen.findByText(/We sent a 6-digit code to kai.moreno@example.test/),
    ).toBeTruthy();
    expect(api.called(signUp)[0]?.body).toEqual({
      name: 'Kai Moreno',
      email: 'kai.moreno@example.test',
      password: 'river-lantern-42',
      locale: 'en',
    });
    type('Code', '274913');
    fireEvent.click(button('Confirm'));
    expect(await screen.findByText('Welcome, Kai Moreno')).toBeTruthy();
    fireEvent.click(button('Get started'));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
  });

  it('keeps the code step and its fields when the tab comes back into view', async () => {
    const { api, slowMe } = setup(NONE);
    await fillSignUp();
    fireEvent.click(button('Create account'));
    await screen.findByText(/We sent a 6-digit code to kai.moreno@example.test/);
    type('Code', '2749');
    const asked = api.called(getMe).length;
    // Away to read the email, then back: the shell asks who is signed in again, and the answer
    // takes a moment, as on a real network (an instant one never shows the loading state).
    slowMe();
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText(/We sent a 6-digit code to kai.moreno@example.test/)).toBeTruthy();
    await waitFor(() => expect(api.called(getMe).length).toBeGreaterThan(asked));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(screen.getByText(/We sent a 6-digit code to kai.moreno@example.test/)).toBeTruthy();
    expect((screen.getByLabelText('Code') as HTMLInputElement).value).toBe('2749');
  });

  it('opens the product’s own first screen after sign-up, when it gives one', async () => {
    const Welcome = ({ name, onDone }: WelcomeProps) => (
      <Text onPress={onDone}>{`First note for ${name}`}</Text>
    );
    setup(NONE, {}, [], Welcome);
    await fillSignUp();
    fireEvent.click(button('Create account'));
    type(await screen.findByLabelText('Code').then(() => 'Code'), '274913');
    fireEvent.click(button('Confirm'));
    fireEvent.click(await screen.findByText('First note for Kai Moreno'));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
  });

  it('says each refusal at sign-up in the view’s words', async () => {
    let answer = refusal(400, 'password_leaked');
    setup(NONE, {}, [[signUp, () => answer]]);
    await fillSignUp();
    type('Password', 'short');
    fireEvent.click(button('Create account'));
    expect(screen.getByText('Use a password of at least 10 characters.')).toBeTruthy();
    type('Password', 'password1234');
    fireEvent.click(button('Create account'));
    expect(await screen.findByText(/shown up in leaks/)).toBeTruthy();
    answer = refusal(400, 'bot_check_failed');
    fireEvent.click(button('Create account'));
    expect(
      await screen.findByText("We couldn't check that you're a person. Try again."),
    ).toBeTruthy();
    answer = refusal(400, 'validation_failed');
    fireEvent.click(button('Create account'));
    expect(await screen.findByText(/Check your email address/)).toBeTruthy();
    answer = refusal(429, 'rate_limited');
    fireEvent.click(button('Create account'));
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
  });

  it('answers a wrong code (or a taken address) alike, sends a new one, and goes back', async () => {
    setup(NONE, {
      [VERIFY]: json(400, { code: 'INVALID_OTP' }),
      'POST /v1/auth/email-otp/send-verification-otp': json(200, { success: true }),
    });
    await fillSignUp();
    fireEvent.click(button('Create account'));
    type(await screen.findByLabelText('Code').then(() => 'Code'), '111111');
    fireEvent.click(button('Confirm'));
    expect(
      await screen.findByText("That code didn't work. Check it, or send a new one."),
    ).toBeTruthy();
    fireEvent.click(button('Send a new code'));
    expect(await screen.findByText('We sent a new code.')).toBeTruthy();
    fireEvent.click(button('Back'));
    expect(await screen.findByLabelText('Your name')).toBeTruthy();
    fireEvent.click(button('Back'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
  });
});

describe('Apple and Google, wired', () => {
  const BOTH: SignInOptions = {
    providers: ['apple', 'google'],
    botCheck: null,
    leakedPasswords: 'refuse',
  };

  it('offers what the Owner turned on, and a phone trades its code with its PKCE verifier', async () => {
    browser.cameBack = 'test://?signin=one-time-code-0123456789';
    let signedIn = () => {};
    const { api, signIn } = setup(BOTH, {}, [
      [
        finishProviderSignIn,
        ({ body }) => {
          expect(body).toEqual({ code: 'one-time-code-0123456789', verifier: expect.any(String) });
          signedIn();
          return { body: { token: 'phone-token' } };
        },
      ],
    ]);
    signedIn = signIn;
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByText('Inside the app')).toBeTruthy();
    // The start carries the challenge; only the verifier kept in memory matches it.
    const opened = new URL(browser.opened[0] ?? '');
    expect(opened.origin + opened.pathname).toBe('http://api.test/v1/sign-in/google/start');
    const to = new URL(opened.searchParams.get('to') ?? '');
    expect(to.protocol).toBe('test:');
    const challenge = to.searchParams.get('challenge');
    const [finished] = api.called(finishProviderSignIn);
    const { verifier } = (finished as { body: { verifier: string } }).body;
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('says so when a provider’s sign-in came back without signing in', async () => {
    browser.cameBack = 'test://?error=access_denied';
    setup(BOTH);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    expect(
      await screen.findByText(/That didn't work\. Try again, or sign in with your email\./),
    ).toBeTruthy();
  });

  it('shows the web’s failed return on sign-in and sign-up, and nothing when the person closes it', async () => {
    browser.error = 'unavailable';
    setup(BOTH);
    expect(await screen.findByText(/or sign in with your email/)).toBeTruthy();
    browser.error = null;
    fireEvent.click(button('New here? Create an account'));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    await vi.waitFor(() => expect(browser.opened).toHaveLength(1));
    expect(screen.queryByText(/or sign up with your email/)).toBeNull();
  });
});

describe('sign-in pauses after wrong passwords', () => {
  it('says for how long, keeps the reset open, and clears when the email changes', async () => {
    setup(NONE, {
      [SIGN_IN]: json(429, {
        code: 'PASSWORD_LOCKED',
        message: 'paused',
        details: { minutes: 12 },
      }),
    });
    type(await screen.findByLabelText('Email').then(() => 'Email'), 'ana@example.test');
    type('Password', 'a-wrong-password');
    fireEvent.click(button('Sign in'));
    expect(await screen.findByText(/paused for 12 minutes/)).toBeTruthy();
    expect(button('Sign in').getAttribute('aria-disabled')).toBe('true');
    type('Email', 'someone@example.test');
    expect(screen.queryByText(/paused for/)).toBeNull();
  });
});
