// The console's reset, wired to the leak check: the mode read once from the sign-in options, the
// check after a pause once the new password is long enough (only its hash's prefix sent), and an
// answer that counts only for the password still typed.
import { createHash } from 'node:crypto';
import type { SignInOptions } from '@buffcore/contracts/identity';
import { createClient } from '@buffcore/sdk';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeFetch, renderIn } from '../../test/helpers.tsx';
import { ForgotPassword } from './ForgotPassword.tsx';

afterEach(cleanup);

const LEAKED = 'password1234';
const hash = (password: string) => createHash('sha1').update(password).digest('hex').toUpperCase();
const PREFIX = hash(LEAKED).slice(0, 5);
const LEAKS = `GET /v1/sign-in/leaks/${PREFIX}`;
const REFUSE = /shown up in leaks from other sites\. Choose another\./;
const WARN = 'This password has shown up in leaks from other sites. Another one would be safer.';

const save = () => screen.getByRole('button', { name: 'Set new password' }) as HTMLButtonElement;
const typePassword = (value: string) =>
  fireEvent.change(screen.getByLabelText('New password'), { target: { value } });
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 600)));

async function open(mode: SignInOptions['leakedPasswords']) {
  const api = fakeFetch({
    'GET /v1/sign-in/options': () => ({
      body: { providers: [], botCheck: null, leakedPasswords: mode },
    }),
    [LEAKS]: () => ({ body: { suffixes: [hash(LEAKED).slice(5)] } }),
    'POST /v1/auth/email-otp/request-password-reset': () => ({ body: { success: true } }),
  });
  // `held.on`: the leaks route answers only when `release` is called, as on a slow network.
  const held = { on: false, release: () => {} };
  const fetch = (async (url: string, init?: RequestInit) => {
    if (held.on && url.includes('/v1/sign-in/leaks/'))
      await new Promise<void>((resolve) => (held.release = resolve));
    return api.fetch(url, init);
  }) as typeof api.fetch;
  renderIn(
    <ForgotPassword
      api={createClient({ baseUrl: 'http://api.test', fetch })}
      product="playground"
      env="development"
      onSignIn={() => undefined}
    />,
  );
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'op@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
  fireEvent.change(await screen.findByLabelText('Code from the email'), {
    target: { value: '481920' },
  });
  const leaks = () => api.calls.filter((c) => c.key.startsWith('GET /v1/sign-in/leaks/'));
  return { leaks, held };
}

describe('the console’s reset, a leaked new password said as it’s typed', () => {
  it('refuse: says so and keeps Save off; another password clears it', async () => {
    const { leaks } = await open('refuse');
    typePassword(LEAKED);
    expect(await screen.findByText(REFUSE, {}, { timeout: 2000 })).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(leaks().map((c) => c.key)).toEqual([LEAKS]);
    typePassword(`${LEAKED}!`);
    expect(screen.queryByText(REFUSE)).toBeNull();
    await pause();
    expect(screen.getByText('At least 10 characters.')).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it('warn: says so as plain help, and Save works', async () => {
    await open('warn');
    typePassword(LEAKED);
    expect(await screen.findByText(WARN, {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).toBeNull();
    expect(save().disabled).toBe(false);
  });

  it('off makes no call, and nothing is checked below the shortest length', async () => {
    const offMode = await open('off');
    typePassword(LEAKED);
    await pause();
    expect(offMode.leaks()).toEqual([]);
    cleanup();
    const short = await open('refuse');
    typePassword('password1');
    await pause();
    expect(short.leaks()).toEqual([]);
  });

  it('an edit while a check is out drops its answer', async () => {
    const { held } = await open('refuse');
    held.on = true;
    typePassword(LEAKED);
    await pause();
    typePassword(`${LEAKED}!`);
    held.on = false;
    await act(async () => held.release());
    await pause();
    expect(screen.queryByText(REFUSE)).toBeNull();
    expect(save().disabled).toBe(false);
  });

  it('an edit before the pause ends sends nothing for the old password', async () => {
    const { leaks } = await open('refuse');
    typePassword(LEAKED);
    typePassword(`${LEAKED}!`);
    await pause();
    expect(leaks()).toHaveLength(1);
    expect(leaks()[0]?.key).not.toBe(LEAKS);
    expect(screen.queryByText(REFUSE)).toBeNull();
  });
});
