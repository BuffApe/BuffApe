// E2's views: sign-up (the form with its rule, the email check, done, the errors, an address that
// already has an account), Apple and Google, and sign-in's link to sign-up and locked-out state.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { SignInView, type SignInViewProps } from '../SignInView.tsx';
import { configureThemes } from '../themes.ts';
import { ProviderButtons } from './ProviderButtons.tsx';
import { SignUpView, type SignUpViewProps } from './SignUpView.tsx';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const disabled = (name: string | RegExp) => button(name).getAttribute('aria-disabled') === 'true';

const base: SignUpViewProps = {
  step: 'form',
  name: '',
  email: '',
  password: '',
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
const filled = {
  ...base,
  name: 'Kai Moreno',
  email: 'kai@example.test',
  password: 'long-enough-1',
};

describe('SignUpView', () => {
  it('asks for the details with the password rule, and creates the account once filled', () => {
    const onSubmit = vi.fn();
    show(<SignUpView {...base} />);
    screen.getByText('At least 10 characters.');
    for (const label of ['Your name', 'Email', 'Password']) screen.getByLabelText(label);
    expect(disabled('Create account')).toBe(true);
    cleanup();
    show(<SignUpView {...filled} onSubmit={onSubmit} />);
    fireEvent.click(button('Create account'));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('offers Apple and Google, Apple first, and the terms when given', () => {
    const onProvider = vi.fn();
    show(
      <SignUpView
        {...base}
        providers={['google', 'apple']}
        onProvider={onProvider}
        onTerms={vi.fn()}
        onPrivacy={vi.fn()}
      />,
    );
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names.indexOf('Continue with Apple')).toBeLessThan(
      names.indexOf('Continue with Google'),
    );
    fireEvent.click(button('Continue with Google'));
    expect(onProvider).toHaveBeenCalledWith('google');
    screen.getByText(/you agree to the terms of use/);
    button('Read the privacy policy');
  });

  it('confirms the email with a code, the same words for an address that has an account', () => {
    show(<SignUpView {...filled} step="code" code="123456" />);
    screen.getByText(/We sent a 6-digit code to kai@example.test/);
    screen.getByText(/Already have an account with this email\?/);
    button('Send a new code');
    expect(disabled('Confirm')).toBe(false);
  });

  it('says each error in words that say what to do, in Spanish too', () => {
    show(<SignUpView {...filled} error="tooShort" />);
    screen.getByText('Use a password of at least 10 characters.');
    cleanup();
    show(<SignUpView {...filled} error="tooCommon" />, 'es');
    screen.getByText(/Esa contraseña es muy fácil de adivinar/);
    cleanup();
    show(<SignUpView {...filled} error="botCheck" />);
    screen.getByText("We couldn't check that you're a person. Try again.");
    cleanup();
    show(<SignUpView {...filled} error="providerFailed" />, 'es');
    screen.getByText(/regístrate con tu correo/);
  });

  it('done welcomes the person by name, with no way back', () => {
    const onStart = vi.fn();
    show(<SignUpView {...filled} step="done" onStart={onStart} />);
    screen.getByText('Welcome, Kai Moreno');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    fireEvent.click(button('Get started'));
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe('ProviderButtons', () => {
  it('shows nothing when no provider is on', () => {
    const { container } = show(<ProviderButtons providers={[]} onProvider={vi.fn()} />);
    expect(container.textContent).toBe('');
  });
});

describe('SignInView with E2', () => {
  const signIn: SignInViewProps = {
    step: 'password',
    email: 'kai@example.test',
    password: 'secret-long',
    code: '',
    onEmail: vi.fn(),
    onPassword: vi.fn(),
    onCode: vi.fn(),
    onSubmit: vi.fn(),
    onResend: vi.fn(),
    onBack: vi.fn(),
  };

  it('offers sign-up and the providers when given', () => {
    const onSignUp = vi.fn();
    show(<SignInView {...signIn} onSignUp={onSignUp} providers={['apple']} onProvider={vi.fn()} />);
    button('Continue with Apple');
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    fireEvent.click(button('New here? Create an account'));
    expect(onSignUp).toHaveBeenCalledOnce();
  });

  it('locked out: says how long, keeps sign-in off and the reset on', () => {
    show(<SignInView {...signIn} locked={{ minutes: 15 }} onForgotPassword={vi.fn()} />);
    screen.getByText(/paused for 15 minutes/);
    expect(disabled('Sign in')).toBe(true);
    expect(disabled('Forgot your password?')).toBe(false);
  });
});
