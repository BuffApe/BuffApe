import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../../test/helpers.tsx';
import { NotOperatorView } from './NotOperatorView.tsx';
import { SignInView } from './SignInView.tsx';
import { TwoFactorSetupView } from './TwoFactorSetupView.tsx';

const base = { product: 'playground', env: 'development' as const };

describe('SignInView', () => {
  it('password step: sends the email and password', () => {
    const onSignIn = vi.fn();
    renderIn(
      <SignInView
        {...base}
        step="password"
        onSignIn={onSignIn}
        onVerify={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Sign in to the admin console' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' owner@example.test ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw-1234567890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignIn).toHaveBeenCalledWith('owner@example.test', 'pw-1234567890');
  });

  it('two-step branch: asks for the authenticator code, or a backup code', () => {
    const onVerify = vi.fn();
    const onBack = vi.fn();
    renderIn(
      <SignInView
        {...base}
        step="code"
        error="That code didn’t work."
        onSignIn={vi.fn()}
        onVerify={onVerify}
        onBack={onBack}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Enter your sign-in code' })).toBeTruthy();
    expect(screen.getByText(/6-digit code for playground/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('That code didn’t work.');
    const code = screen.getByLabelText('Code');
    expect(code.getAttribute('autocomplete')).toBe('one-time-code');
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(onVerify).toHaveBeenLastCalledWith('123456', false);

    fireEvent.click(screen.getByRole('button', { name: 'Use a backup code' }));
    fireEvent.change(screen.getByLabelText('Backup code'), { target: { value: 'abcde-fghij' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(onVerify).toHaveBeenLastCalledWith('abcde-fghij', true);

    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('busy: the button shows progress and can’t be pressed twice', () => {
    renderIn(
      <SignInView
        {...base}
        step="password"
        busy
        onSignIn={vi.fn()}
        onVerify={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Sign in' }).getAttribute('aria-busy')).toBe('true');
  });
});

describe('TwoFactorSetupView', () => {
  it('password step: starts setup with the password', () => {
    const onStart = vi.fn();
    renderIn(
      <TwoFactorSetupView
        {...base}
        step="password"
        onStart={onStart}
        onVerify={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Turn on two-step sign-in' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onStart).toHaveBeenCalledWith('pw');
  });

  it('scan step: the QR code, the key as text, backup codes once, and a code to verify', () => {
    const onVerify = vi.fn();
    const onSignOut = vi.fn();
    renderIn(
      <TwoFactorSetupView
        {...base}
        step="scan"
        qr="data:image/png;base64,AAAA"
        secret="JBSWY3DPEHPK3PXP"
        backupCodes={['aaaaa-11111', 'bbbbb-22222']}
        onStart={vi.fn()}
        onVerify={onVerify}
        onSignOut={onSignOut}
      />,
    );
    expect(screen.getByRole('img', { name: /QR code/ }).getAttribute('src')).toContain(
      'data:image/png',
    );
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Backup codes' }).textContent).toContain('aaaaa-11111');
    expect(screen.getByText(/won’t be shown again/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-step sign-in' }));
    expect(onVerify).toHaveBeenCalledWith('654321');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});

describe('NotOperatorView', () => {
  it('says who is signed in and offers sign out', () => {
    const onSignOut = vi.fn();
    renderIn(<NotOperatorView {...base} email="member@example.test" onSignOut={onSignOut} />);
    expect(screen.getByText(/member@example.test isn’t an operator/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});
