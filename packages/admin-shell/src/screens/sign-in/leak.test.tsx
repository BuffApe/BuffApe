// The console's new password found in known leaks: `refuse` says so and keeps Save off; `warn`
// says so and Save works. The words take the length rule's place.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { ForgotPasswordView, type ForgotPasswordViewProps } from './ForgotPasswordView.tsx';

afterEach(cleanup);

const show = (props: Partial<ForgotPasswordViewProps>) => {
  const translator = createI18n({ catalogs: [adminCatalog], locale: 'en' });
  const base: ForgotPasswordViewProps = {
    product: 'Playground',
    env: 'development',
    step: 'code',
    email: 'owner@example.test',
    code: '481920',
    password: 'password1234',
    minLength: 10,
    onSend: vi.fn(),
    onSave: vi.fn(),
    onSignIn: vi.fn(),
  };
  return render(
    <I18nProvider translator={translator}>
      <ForgotPasswordView {...base} {...props} />
    </I18nProvider>,
  );
};
const save = () => screen.getByRole('button', { name: 'Set new password' }) as HTMLButtonElement;

describe('the console’s new password, found in leaks', () => {
  it('refuse: says so in place of the rule and keeps Save off', () => {
    const onSave = vi.fn();
    show({ leak: 'refuse', onSave });
    screen.getByText(/shown up in leaks from other sites\. Choose another\./);
    expect(screen.queryByText('At least 10 characters.')).toBeNull();
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(onSave).not.toHaveBeenCalled();
  });

  it('warn: says so as plain help (not an error), and Save works', () => {
    const onSave = vi.fn();
    show({ leak: 'warn', onSave });
    screen.getByText(
      'This password has shown up in leaks from other sites. Another one would be safer.',
    );
    expect(screen.queryByText('At least 10 characters.')).toBeNull();
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith('481920', 'password1234');
  });
});
