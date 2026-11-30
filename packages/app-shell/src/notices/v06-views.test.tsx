// v0.6's app views (P3): forgot password, "Report a problem", and the maintenance and paused notices.
import { createI18n, formatDateTime } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import { ForgotPasswordView } from '../password/ForgotPasswordView.tsx';
import { ReportProblemSheet } from '../reports/ReportProblemSheet.tsx';
import { SettingsView } from '../Settings.tsx';
import { SignInView } from '../SignInView.tsx';
import { configureThemes } from '../themes.ts';
import { MaintenanceView } from './MaintenanceView.tsx';
import { PausedView } from './PausedView.tsx';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const disabled = (name: string | RegExp) => button(name).getAttribute('aria-disabled') === 'true';

describe('ForgotPasswordView', () => {
  const base = {
    email: 'kai@example.test',
    code: '',
    password: '',
    minLength: 10,
    onEmail: vi.fn(),
    onCode: vi.fn(),
    onPassword: vi.fn(),
    onSend: vi.fn(),
    onSave: vi.fn(),
    onSignIn: vi.fn(),
  };

  it('asks for the email, then sends a code', () => {
    const onSend = vi.fn();
    show(<ForgotPasswordView {...base} step="email" onSend={onSend} />);
    screen.getByText(/We'll send you a 6-digit code/);
    fireEvent.click(button('Send code'));
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('never says whether the address has an account, and saves only with a code and a password', () => {
    const onSave = vi.fn();
    const { rerender } = show(<ForgotPasswordView {...base} step="code" onSave={onSave} />);
    screen.getByText(
      'If kai@example.test has an account, a 6-digit code is on its way. It works for 10 minutes.',
    );
    screen.getByText('At least 10 characters.');
    expect(disabled('Set new password')).toBe(true);
    const translator = createI18n({ catalogs: [shellCatalog], locale: 'en' });
    rerender(
      <I18nProvider translator={translator}>
        <ForgotPasswordView
          {...base}
          step="code"
          code="481920"
          password="long-enough-1"
          onSave={onSave}
        />
      </I18nProvider>,
    );
    fireEvent.click(button('Set new password'));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('says why a step failed, without red', () => {
    show(<ForgotPasswordView {...base} step="code" error="wrongCode" />);
    screen.getByText("That code didn't work. Check it, or send a new one.");
    cleanup();
    show(<ForgotPasswordView {...base} step="email" error="tooMany" />);
    screen.getByText('Too many codes for this email. Wait an hour, then try again.');
    cleanup();
    show(<ForgotPasswordView {...base} step="code" error="tooShort" />);
    screen.getByText('Use at least 10 characters.');
  });

  it('ends on sign-in, in Spanish too', () => {
    const onSignIn = vi.fn();
    show(<ForgotPasswordView {...base} step="done" onSignIn={onSignIn} />, 'es');
    screen.getByText(/se cerró tu sesión en todos los dispositivos/);
    fireEvent.click(button('Iniciar sesión'));
    expect(onSignIn).toHaveBeenCalledOnce();
  });

  it('is offered on sign-in only when the shell wires it', () => {
    const props = {
      step: 'password' as const,
      email: '',
      password: '',
      code: '',
      onEmail: vi.fn(),
      onPassword: vi.fn(),
      onCode: vi.fn(),
      onSubmit: vi.fn(),
      onResend: vi.fn(),
      onBack: vi.fn(),
    };
    show(<SignInView {...props} />);
    expect(screen.queryByText('Forgot your password?')).toBeNull();
    cleanup();
    const onForgotPassword = vi.fn();
    show(<SignInView {...props} onForgotPassword={onForgotPassword} />);
    fireEvent.click(button('Forgot your password?'));
    expect(onForgotPassword).toHaveBeenCalledOnce();
  });
});

describe('ReportProblemSheet', () => {
  const base = {
    categories: ['problem'],
    category: 'problem',
    onCategory: vi.fn(),
    text: '',
    onText: vi.fn(),
    onSend: vi.fn(),
    onClose: vi.fn(),
  };

  it('sends only once something is written; one category shows no choice', () => {
    const onSend = vi.fn();
    show(<ReportProblemSheet {...base} onSend={onSend} />);
    screen.getByText('Up to 2,000 characters.');
    expect(screen.queryByText('What is it about?')).toBeNull();
    expect(disabled('Send')).toBe(true);
    cleanup();
    show(<ReportProblemSheet {...base} text="The page went blank." onSend={onSend} />);
    fireEvent.click(button('Send'));
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('offers the product’s categories by their names', () => {
    const onCategory = vi.fn();
    const translator = createI18n({
      catalogs: [shellCatalog, { en: { 'shell.reports.category.question': 'A question' } }],
      locale: 'en',
    });
    render(
      <I18nProvider translator={translator}>
        <ReportProblemSheet
          {...base}
          categories={['problem', 'question']}
          onCategory={onCategory}
        />
      </I18nProvider>,
    );
    screen.getByText('What is it about?');
    fireEvent.click(screen.getByText('A question'));
    expect(onCategory).toHaveBeenCalledWith('question');
  });

  it('says when the hour’s reports are used up, and thanks once sent', () => {
    show(<ReportProblemSheet {...base} text="x" error="tooMany" />);
    screen.getByText("You've already sent 5 reports this hour. Please try again later.");
    cleanup();
    const onClose = vi.fn();
    show(<ReportProblemSheet {...base} sent onClose={onClose} />);
    screen.getByText('We got your report, and someone on our team will look at it.');
    fireEvent.click(button('Done'));
    expect(onClose).toHaveBeenCalled();
  });

  it('is offered in Settings only when the shell wires it', () => {
    const onReport = vi.fn();
    show(
      <SettingsView
        languages={[{ id: 'en', label: 'English' }]}
        locale="en"
        onLocale={vi.fn()}
        mode="system"
        onMode={vi.fn()}
        email="kai@example.test"
        onSignOut={vi.fn()}
        onReport={onReport}
      />,
    );
    fireEvent.click(button(/Report a problem/));
    expect(onReport).toHaveBeenCalledOnce();
  });
});

describe('notices', () => {
  it('maintenance says when it should be back, through Intl, or soon', () => {
    const backBy = '2026-10-14T15:00:00Z';
    show(<MaintenanceView backBy={backBy} onRetry={vi.fn()} />);
    screen.getByText("We're doing some maintenance");
    screen.getByText(`We'll be back by ${formatDateTime('en', backBy)}.`);
    cleanup();
    const onRetry = vi.fn();
    show(<MaintenanceView backBy={null} onRetry={onRetry} />, 'es');
    screen.getByText('Vuelve a intentarlo pronto.');
    fireEvent.click(button('Intentar de nuevo'));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('a paused profile says so by name, and goes back to the picker', () => {
    const onOther = vi.fn();
    show(<PausedView name="Kai" onOther={onOther} />);
    screen.getByText('Kai is paused for now');
    fireEvent.click(button('Choose another profile'));
    expect(onOther).toHaveBeenCalledOnce();
  });
});
