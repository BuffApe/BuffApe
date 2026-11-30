import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, product } from '../../test/helpers.tsx';

afterEach(cleanup);

const signedOut = {
  'GET /v1/me': () => ({
    status: 401,
    body: { code: 'unauthenticated', messageKey: 'core.errors.unauthenticated' },
  }),
};

function start(handlers: Handlers) {
  window.history.replaceState(null, '', '/');
  const api = fakeFetch({ ...signedOut, ...handlers });
  const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch });
  render(<Admin />);
  return api;
}

const button = (name: string) => screen.getByRole('button', { name });
const bodyOf = (api: ReturnType<typeof fakeFetch>, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body);

describe('the console’s forgot password', () => {
  it('emails a code, sets the new password with it, and goes back to sign-in', async () => {
    let codes = 0;
    const api = start({
      'POST /v1/auth/email-otp/request-password-reset': () => {
        codes += 1;
        return codes > 2
          ? { status: 429, body: { code: 'TOO_MANY_CODES', message: 'Too many' } }
          : { body: { success: true } };
      },
      'POST /v1/auth/email-otp/reset-password': (body) =>
        (body as { otp: string }).otp === '123456'
          ? { body: { success: true } }
          : { status: 400, body: { code: 'INVALID_OTP', message: 'Invalid OTP' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' owner@example.test ' } });
    fireEvent.click(button('Send code'));
    const code = await screen.findByLabelText('Code from the email');
    expect(screen.getByText(/owner@example\.test/)).toBeTruthy();

    // Too short is said before anything is sent; a wrong code is the server's answer.
    fireEvent.change(code, { target: { value: '000000' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.click(button('Set new password'));
    expect((await screen.findByRole('alert')).textContent).toContain('at least 10 characters');
    expect(bodyOf(api, 'POST /v1/auth/email-otp/reset-password')).toEqual([]);
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a-new-long-password' },
    });
    fireEvent.click(button('Set new password'));
    expect((await screen.findByRole('alert')).textContent).toContain('That code didn’t work');

    fireEvent.click(button('Send a new code'));
    expect(await screen.findByText('We sent a new code.')).toBeTruthy();
    fireEvent.click(button('Send a new code'));
    expect((await screen.findByRole('alert')).textContent).toContain('Too many codes');

    fireEvent.change(screen.getByLabelText('Code from the email'), { target: { value: '123456' } });
    fireEvent.click(button('Set new password'));
    expect(await screen.findByRole('heading', { name: 'Password changed' })).toBeTruthy();
    expect(bodyOf(api, 'POST /v1/auth/email-otp/request-password-reset')[0]).toEqual({
      email: 'owner@example.test',
    });
    expect(bodyOf(api, 'POST /v1/auth/email-otp/reset-password').at(-1)).toEqual({
      email: 'owner@example.test',
      otp: '123456',
      password: 'a-new-long-password',
    });

    fireEvent.click(button('Sign in'));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });

  it('goes back to sign-in from the first step', async () => {
    start({});
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    fireEvent.click(button('Back to sign-in'));
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });
});
