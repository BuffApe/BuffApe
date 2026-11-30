import { getMe } from '@buffcore/contracts/identity';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { refusal, routeApi, showScreen } from '../../test/route-api.tsx';
import { configureThemes } from '../themes.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const button = (name: string) => screen.getByRole('button', { name });
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });
const REQUEST = 'POST /v1/auth/email-otp/request-password-reset';
const RESET = 'POST /v1/auth/email-otp/reset-password';

/** Signed out, so the shell shows sign-in; the reset paths answer as given. */
function setup(raw: Record<string, () => Response>) {
  const sent: Record<string, unknown[]> = { [REQUEST]: [], [RESET]: [] };
  const api = routeApi([[getMe, () => refusal(401, 'unauthenticated')]], raw);
  const fetch = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    if (key in sent) sent[key]?.push(JSON.parse(String(init.body)));
    return api.fetch(url, init);
  }) as typeof globalThis.fetch;
  showScreen({ fetch }, null);
  return sent;
}

describe('forgot password in the app', () => {
  it('from sign-in: emails a code, sets the new password, then back to sign-in', async () => {
    let codes = 0;
    const sent = setup({
      [REQUEST]: () => {
        codes += 1;
        return codes > 2
          ? json(429, { code: 'TOO_MANY_CODES', message: 'Too many' })()
          : json(200, { success: true })();
      },
      [RESET]: () =>
        (sent[RESET]?.at(-1) as { otp?: string } | undefined)?.otp === '123456'
          ? json(200, { success: true })()
          : json(400, { code: 'INVALID_OTP', message: 'Invalid OTP' })(),
    });
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'ana@example.test' },
    });
    fireEvent.click(button('Forgot your password?'));
    // The address typed at sign-in comes along.
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ana@example.test');
    fireEvent.click(button('Send code'));
    expect(await screen.findByText(/If ana@example\.test has an account/)).toBeTruthy();
    expect(sent[REQUEST]).toEqual([{ email: 'ana@example.test' }]);

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '000000' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.click(button('Set new password'));
    expect(await screen.findByText('Use at least 10 characters.')).toBeTruthy();
    expect(sent[RESET]).toEqual([]);

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a-new-long-password' },
    });
    fireEvent.click(button('Set new password'));
    expect(await screen.findByText(/That code didn't work/)).toBeTruthy();

    fireEvent.click(button('Send a new code'));
    expect(await screen.findByText('We sent a new code.')).toBeTruthy();
    fireEvent.click(button('Send a new code'));
    expect(await screen.findByText(/Too many codes for this email/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(button('Set new password'));
    expect(await screen.findByText(/Your new password is set/)).toBeTruthy();
    expect(sent[RESET]?.at(-1)).toEqual({
      email: 'ana@example.test',
      otp: '123456',
      password: 'a-new-long-password',
    });
    fireEvent.click(button('Sign in'));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });

  it('says so when the API is out of reach, and goes back with the arrow', async () => {
    setup({
      [REQUEST]: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.test' } });
    fireEvent.click(button('Send code'));
    expect(await screen.findByText(/connection/i)).toBeTruthy();
    fireEvent.click(button('Back'));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });
});
