// The leak check as it's typed, wired into sign-up and the reset: the product's mode from the
// sign-in options, the check after a pause once the password is long enough, only the hash's
// prefix sent, and an answer that counts only for the password still typed.
import { createHash } from 'node:crypto';
import {
  getMe,
  getPasswordLeaks,
  getSignInOptions,
  type SignInOptions,
} from '@buffcore/contracts/identity';
import { themes } from '@buffcore/tokens';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { refusal, routeApi, showScreen } from '../../test/route-api.tsx';
import { configureThemes } from '../themes.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const LEAKED = 'password1234';
const CLEAN = 'river-lantern-42';
const hash = (password: string) => createHash('sha1').update(password).digest('hex').toUpperCase();
const REFUSE = /shown up in leaks from other sites\. Choose another\./;
const WARN = 'This password has shown up in leaks from other sites. Another one would be safer.';
const RULE = 'At least 10 characters.';

const button = (name: string) => screen.getByRole('button', { name });
const off = (name: string) => button(name).getAttribute('aria-disabled') === 'true';
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Longer than the pause before a check, and its answer. */
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 600)));

/** Signed out; the options name `mode`; the leaks route knows LEAKED; `hold` delays its answers. */
function setup(mode: SignInOptions['leakedPasswords']) {
  let release: (() => void) | undefined;
  const held = { on: false };
  const api = routeApi(
    [
      [getMe, () => refusal(401, 'unauthenticated')],
      [
        getSignInOptions,
        () => ({ body: { providers: [], botCheck: null, leakedPasswords: mode } }),
      ],
      [getPasswordLeaks, () => ({ body: { suffixes: ['0'.repeat(35), hash(LEAKED).slice(5)] } })],
    ],
    { 'POST /v1/auth/email-otp/request-password-reset': () => Response.json({ success: true }) },
  );
  const fetch = (async (url: string, init: RequestInit) => {
    if (held.on && url.includes('/v1/sign-in/leaks/'))
      await new Promise<void>((resolve) => (release = resolve));
    return api.fetch(url, init);
  }) as typeof api.fetch;
  showScreen({ fetch }, null);
  const leaks = () => api.called(getPasswordLeaks);
  return { leaks, held, release: () => act(async () => release?.()) };
}

async function openSignUp() {
  fireEvent.click(await screen.findByRole('button', { name: 'New here? Create an account' }));
  type('Your name', 'Kai Moreno');
  type('Email', 'kai.moreno@example.test');
}

async function openReset() {
  fireEvent.change(await screen.findByLabelText('Email'), {
    target: { value: 'ana@example.test' },
  });
  fireEvent.click(button('Forgot your password?'));
  fireEvent.click(button('Send code'));
  await screen.findByLabelText('Code');
  type('Code', '481920');
}

describe('sign-up: a leaked password said as it is typed', () => {
  it('refuse: says so in place of the rule, keeps Create account off, sends only a prefix', async () => {
    const { leaks } = setup('refuse');
    await openSignUp();
    type('Password', LEAKED);
    expect(await screen.findByText(REFUSE, {}, { timeout: 2000 })).toBeTruthy();
    expect(off('Create account')).toBe(true);
    expect(leaks().map((c) => c.params)).toEqual([{ prefix: hash(LEAKED).slice(0, 5) }]);
    // Another password clears it at once; a clean one shows the rule.
    type('Password', CLEAN);
    expect(screen.queryByText(REFUSE)).toBeNull();
    await pause();
    expect(screen.getByText(RULE)).toBeTruthy();
    expect(off('Create account')).toBe(false);
  });

  it('warn: says so as plain help, and Create account works', async () => {
    setup('warn');
    await openSignUp();
    type('Password', LEAKED);
    expect(await screen.findByText(WARN, {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).not.toBe('true');
    expect(off('Create account')).toBe(false);
  });

  it('off checks nothing; below the shortest length nothing is checked either', async () => {
    const offMode = setup('off');
    await openSignUp();
    type('Password', LEAKED);
    await pause();
    expect(offMode.leaks()).toEqual([]);
    expect(screen.getByText(RULE)).toBeTruthy();
    cleanup();
    const short = setup('refuse');
    await openSignUp();
    type('Password', 'password1');
    await pause();
    expect(short.leaks()).toEqual([]);
  });

  it('an edit while a check is out drops its answer', async () => {
    const { leaks, held, release } = setup('refuse');
    await openSignUp();
    held.on = true;
    type('Password', LEAKED);
    await pause();
    expect(leaks()).toHaveLength(0); // still held at the fetch
    type('Password', `${LEAKED}!`);
    held.on = false;
    await release();
    await pause();
    expect(screen.queryByText(REFUSE)).toBeNull();
    expect(off('Create account')).toBe(false);
  });
});

describe('the reset: a leaked new password said as it is typed', () => {
  it('refuse keeps Set new password off; warn says so and lets it through', async () => {
    setup('refuse');
    await openReset();
    type('New password', LEAKED);
    expect(await screen.findByText(REFUSE, {}, { timeout: 2000 })).toBeTruthy();
    expect(off('Set new password')).toBe(true);
    cleanup();
    setup('warn');
    await openReset();
    type('New password', LEAKED);
    expect(await screen.findByText(WARN, {}, { timeout: 2000 })).toBeTruthy();
    expect(off('Set new password')).toBe(false);
  });

  it('a clean password shows the rule; off makes no call', async () => {
    const clean = setup('refuse');
    await openReset();
    type('New password', CLEAN);
    await pause();
    expect(clean.leaks()).toHaveLength(1);
    expect(screen.getByText(RULE)).toBeTruthy();
    cleanup();
    const offMode = setup('off');
    await openReset();
    type('New password', LEAKED);
    await pause();
    expect(offMode.leaks()).toEqual([]);
  });
});
