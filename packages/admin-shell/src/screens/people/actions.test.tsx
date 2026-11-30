// People's safe actions on the views (v0.6, P3): resend the email check, pause and resume, and
// what each asks first; forgot password in the console's sign-in.
import { formatDateTime } from '@buffcore/i18n';
import { createClient } from '@buffcore/sdk';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fakeFetch, renderIn } from '../../test/helpers.tsx';
import { account, profile } from '../../test/people.tsx';
import { ForgotPassword } from '../sign-in/ForgotPassword.tsx';
import { ForgotPasswordView } from '../sign-in/ForgotPasswordView.tsx';
import { SignInView } from '../sign-in/SignInView.tsx';
import { AccountView } from './AccountView.tsx';
import { AccountScene, ProfileScene } from './action-scenes.tsx';
import { ProfileView } from './ProfileView.tsx';

const noop = () => undefined;
const [first, second] = account.members;

describe('AccountView › resend the email check', () => {
  it('marks only unconfirmed members, and resends for the one asked', () => {
    const onResend = vi.fn();
    renderIn(
      <AccountView
        account={account}
        tabs={[]}
        tab={undefined}
        onTab={noop}
        emailCheck={{ unconfirmed: [second?.userId ?? ''], onResend }}
      />,
    );
    const list = screen.getByRole('table', { name: 'Members of this account' });
    expect(within(list).getAllByText('Not confirmed')).toHaveLength(1);
    fireEvent.click(within(list).getByRole('button', { name: 'Resend the email check' }));
    expect(onResend).toHaveBeenCalledWith(second?.userId);
  });

  it('offers nothing without the action', () => {
    renderIn(<AccountView account={account} tabs={[]} tab={undefined} onTab={noop} />);
    expect(screen.queryByText('Not confirmed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resend the email check' })).toBeNull();
  });

  it('asks first, naming the member and the address', () => {
    renderIn(
      <AccountScene
        account={account}
        unconfirmed={[first?.userId ?? '']}
        resending={first?.userId ?? ''}
      />,
    );
    const dialog = screen.getByRole('dialog');
    within(dialog).getByText(`Resend the email check to ${first?.name}?`);
    within(dialog).getByText(`${first?.email} gets a new 6-digit code to confirm the address.`);
    within(dialog).getByText('Recorded in the audit log.');
  });
});

describe('ProfileView › pause and resume', () => {
  const view = (pausedAt: string | null, onPause = vi.fn(), onResume = vi.fn()) =>
    renderIn(
      <ProfileView
        profile={profile}
        tabs={[]}
        tab={undefined}
        onTab={noop}
        onOpenAccount={noop}
        access={{ pausedAt, onPause, onResume }}
      />,
    );

  it('an active profile offers Pause', () => {
    const onPause = vi.fn();
    view(null, onPause);
    screen.getByText('Active');
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(onPause).toHaveBeenCalledOnce();
  });

  it('a paused one says since when, through Intl, and offers Resume', () => {
    const onResume = vi.fn();
    const at = '2026-10-12T19:20:00Z';
    view(at, vi.fn(), onResume);
    screen.getByText(`Paused since ${formatDateTime('en', at)}`);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(onResume).toHaveBeenCalledOnce();
  });

  it('pausing says what stops and how to undo it; resuming asks too', () => {
    const { unmount } = renderIn(<ProfileScene profile={profile} pausedAt={null} asking="pause" />);
    const name = profile.displayName;
    const dialog = screen.getByRole('dialog');
    within(dialog).getByText(`Pause ${name}?`);
    within(dialog).getByText(
      `No device can use ${name} until you resume it: the app says it’s paused.`,
    );
    within(dialog).getByText(`Resume ${name} at any time.`);
    unmount();
    renderIn(<ProfileScene profile={profile} pausedAt="2026-10-12T19:20:00Z" asking="resume" />);
    within(screen.getByRole('dialog')).getByText(`Resume ${name}?`);
  });
});

describe('Console sign-in › forgot password', () => {
  const base = { product: 'playground', env: 'development' as const, minLength: 10 };

  it('is offered on sign-in when wired', () => {
    const onForgot = vi.fn();
    renderIn(
      <SignInView
        {...base}
        step="password"
        onSignIn={noop}
        onVerify={noop}
        onBack={noop}
        onForgot={onForgot}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }));
    expect(onForgot).toHaveBeenCalledOnce();
  });

  it('sends a code for the email, then saves the code and the new password', () => {
    const onSend = vi.fn();
    const onSave = vi.fn();
    const { unmount } = renderIn(
      <ForgotPasswordView {...base} step="email" onSend={onSend} onSave={onSave} onSignIn={noop} />,
    );
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' op@example.test ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(onSend).toHaveBeenCalledWith('op@example.test');
    unmount();
    renderIn(
      <ForgotPasswordView
        {...base}
        step="code"
        email="op@example.test"
        error="wrongCode"
        onSend={onSend}
        onSave={onSave}
        onSignIn={noop}
      />,
    );
    screen.getByText(
      'If op@example.test has an account, a 6-digit code is on its way. It works for 10 minutes.',
    );
    screen.getByText('That code didn’t work. Check it, or send a new one.');
    fireEvent.change(screen.getByLabelText('Code from the email'), { target: { value: '481920' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'long-enough-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(onSave).toHaveBeenCalledWith('481920', 'long-enough-1');
    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(onSend).toHaveBeenLastCalledWith('op@example.test');
  });

  it.each([
    ['PASSWORD_LEAKED', 'shown up in leaks from other sites'],
    ['INVALID_OTP', 'That code didn’t work'],
  ])('answers a refused reset (%s) in its own words', async (code, words) => {
    const api = fakeFetch({
      'POST /v1/auth/email-otp/request-password-reset': () => ({ body: { success: true } }),
      'POST /v1/auth/email-otp/reset-password': () => ({ status: 400, body: { code } }),
    });
    renderIn(
      <ForgotPassword
        api={createClient({ baseUrl: 'http://api.test', fetch: api.fetch })}
        product="playground"
        env="development"
        onSignIn={noop}
      />,
    );
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'op@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(await screen.findByLabelText('Code from the email'), {
      target: { value: '481920' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'password123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect((await screen.findByRole('alert')).textContent).toContain(words);
  });

  it('says the authenticator is still needed once changed', () => {
    renderIn(
      <ForgotPasswordView {...base} step="done" onSend={noop} onSave={noop} onSignIn={noop} />,
    );
    screen.getByText(/Sign in with it and your authenticator app/);
  });
});
