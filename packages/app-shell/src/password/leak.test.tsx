// A new password found in known leaks, on sign-up and the reset: `refuse` says so and keeps the
// button off; `warn` says so and the button works. The words take the length rule's place.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { SignUpView, type SignUpViewProps } from '../signup/SignUpView.tsx';
import { configureThemes } from '../themes.ts';
import { ForgotPasswordView, type ForgotPasswordViewProps } from './ForgotPasswordView.tsx';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string) => screen.getByRole('button', { name });
const disabled = (name: string) => button(name).getAttribute('aria-disabled') === 'true';
const REFUSE = /shown up in leaks from other sites\. Choose another\./;
const WARN = 'This password has shown up in leaks from other sites. Another one would be safer.';

const signUp: SignUpViewProps = {
  step: 'form',
  name: 'Kai Moreno',
  email: 'kai@example.test',
  password: 'password1234',
  code: '',
  minLength: 10,
  onName: vi.fn(),
  onEmail: vi.fn(),
  onPassword: vi.fn(),
  onCode: vi.fn(),
  onSubmit: vi.fn(),
  onConfirm: vi.fn(),
  onResend: vi.fn(),
  onStart: vi.fn(),
  onBack: vi.fn(),
};
const reset: ForgotPasswordViewProps = {
  step: 'code',
  email: 'kai@example.test',
  code: '481920',
  password: 'password1234',
  minLength: 10,
  onEmail: vi.fn(),
  onCode: vi.fn(),
  onPassword: vi.fn(),
  onSend: vi.fn(),
  onSave: vi.fn(),
  onSignIn: vi.fn(),
};

describe('a password found in leaks', () => {
  it('sign-up: refuse says so in place of the rule and keeps Create account off', () => {
    const onSubmit = vi.fn();
    show(<SignUpView {...signUp} leak="refuse" onSubmit={onSubmit} />);
    screen.getByText(REFUSE);
    expect(screen.queryByText('At least 10 characters.')).toBeNull();
    expect(disabled('Create account')).toBe(true);
    fireEvent.click(button('Create account'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sign-up: warn says so as plain help (not an error), and Create account works', () => {
    const onSubmit = vi.fn();
    show(<SignUpView {...signUp} leak="warn" onSubmit={onSubmit} />);
    screen.getByText(WARN);
    expect(screen.queryByText('At least 10 characters.')).toBeNull();
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).not.toBe('true');
    fireEvent.click(button('Create account'));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('reset: refuse keeps Set new password off; warn lets it through', () => {
    const onSave = vi.fn();
    show(<ForgotPasswordView {...reset} leak="refuse" onSave={onSave} />);
    screen.getByText(REFUSE);
    expect(disabled('Set new password')).toBe(true);
    fireEvent.click(button('Set new password'));
    expect(onSave).not.toHaveBeenCalled();
    cleanup();
    show(<ForgotPasswordView {...reset} leak="warn" onSave={onSave} />);
    screen.getByText(WARN);
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).not.toBe('true');
    fireEvent.click(button('Set new password'));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('says it in Spanish', () => {
    show(<ForgotPasswordView {...reset} leak="warn" />, 'es');
    screen.getByText(/Otra sería más segura/);
  });
});
