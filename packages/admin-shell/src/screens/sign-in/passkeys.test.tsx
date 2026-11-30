// Passkeys at sign-in (a prototype until approved): beside the password, waiting for the browser,
// closed or failed, required alone with the way back in, and adding one when none is left. English
// and en-XA (no string skips `t()`).
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AddPasskeyView } from './AddPasskeyView.tsx';
import { RecoverPasskeyView } from './RecoverPasskeyView.tsx';
import { SignInView, type SignInViewProps } from './SignInView.tsx';

const base: SignInViewProps = {
  product: 'playground',
  env: 'production',
  step: 'password',
  onSignIn: () => {},
  onVerify: () => {},
  onBack: () => {},
};
const passkey = (over: Partial<NonNullable<SignInViewProps['passkey']>> = {}) => ({
  mode: 'offer' as const,
  state: 'idle' as const,
  onStart: () => {},
  onCancel: () => {},
  ...over,
});

describe('signing in with a passkey', () => {
  it('offers it beside the password, which stays', () => {
    const onStart = vi.fn();
    renderIn(<SignInView {...base} passkey={passkey({ onStart })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
    expect(onStart).toHaveBeenCalled();
    expect(screen.getByText('or use your password')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('shows nothing of passkeys to a product that has none', () => {
    renderIn(<SignInView {...base} />);
    expect(screen.queryByRole('button', { name: /passkey/i })).toBeNull();
  });

  it('waits for the browser, with a way to stop and no form', () => {
    const onCancel = vi.fn();
    renderIn(<SignInView {...base} passkey={passkey({ state: 'waiting', onCancel })} />);
    expect(screen.getByRole('status').textContent).toContain('Waiting for your passkey');
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('says a closed window changed nothing, and offers another try or the password', () => {
    const onStart = vi.fn();
    renderIn(<SignInView {...base} passkey={passkey({ state: 'cancelled', onStart })} />);
    expect(screen.getByText('No passkey was used')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onStart).toHaveBeenCalled();
  });

  it('says a passkey that failed did not work', () => {
    renderIn(<SignInView {...base} passkey={passkey({ state: 'failed' })} />);
    expect(screen.getByText('That passkey didn’t work')).toBeTruthy();
  });

  it('with require, shows the passkey alone and the way back for a lost one', () => {
    const onLost = vi.fn();
    renderIn(<SignInView {...base} passkey={passkey({ mode: 'require', onLost })} />);
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByText('or use your password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lost your passkey?' }));
    expect(onLost).toHaveBeenCalled();
  });

  it('with require, offers the password route to an operator with no passkey yet, and back', () => {
    renderIn(<SignInView {...base} passkey={passkey({ mode: 'require' })} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'No passkey yet? Sign in with your password' }),
    );
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByText(/Only for an operator with no passkey yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use a passkey instead' }));
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('refuses the password route in the same words a wrong password gets, and points at the passkey', () => {
    renderIn(
      <SignInView
        {...base}
        passkey={passkey({ mode: 'require' })}
        withPassword
        error="That didn’t work. Check your email and password. If you have a passkey, sign in with it instead."
      />,
    );
    expect(screen.getByText(/If you have a passkey, sign in with it instead/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use a passkey instead' })).toBeTruthy();
  });

  it('with require, can open on the password route', () => {
    const onSignIn = vi.fn();
    renderIn(
      <SignInView
        {...base}
        onSignIn={onSignIn}
        passkey={passkey({ mode: 'require' })}
        withPassword
      />,
    );
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a long password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignIn).toHaveBeenCalledWith('ana@example.test', 'a long password');
  });

  it('with require and a failed passkey, points at getting back in, not at a password', () => {
    renderIn(<SignInView {...base} passkey={passkey({ mode: 'require', state: 'failed' })} />);
    expect(screen.getByText(/get back in if you lost your passkey/)).toBeTruthy();
    expect(screen.queryByText(/use your password below/)).toBeNull();
  });

  it('opens the code step on backup codes after a lost passkey', () => {
    renderIn(<SignInView {...base} step="code" recovering />);
    expect(screen.getByLabelText('Backup code')).toBeTruthy();
  });

  it('lets no word skip t() in any passkey state', () => {
    for (const state of ['idle', 'waiting', 'cancelled', 'failed'] as const) {
      for (const mode of ['offer', 'require'] as const) {
        const { container, unmount } = renderIn(
          <SignInView {...base} passkey={passkey({ state, mode, onLost: () => {} })} />,
          'en-XA',
        );
        expect(plainEnglish(container, ['playground'])).toEqual([]);
        unmount();
      }
    }
  });
});

describe('getting back in without a passkey', () => {
  it('names the three steps and continues with the password', () => {
    const onContinue = vi.fn();
    renderIn(
      <RecoverPasskeyView
        product="playground"
        env="production"
        onContinue={onContinue}
        onBack={() => {}}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a long password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledWith('ana@example.test', 'a long password');
    expect(screen.getByText(/Ask an Owner to reset your sign-in/)).toBeTruthy();
  });

  it('is all translated', () => {
    const { container } = renderIn(
      <RecoverPasskeyView
        product="playground"
        env="production"
        error="Wrong"
        onContinue={() => {}}
        onBack={() => {}}
      />,
      'en-XA',
    );
    expect(plainEnglish(container, ['playground', 'Wrong'])).toEqual([]);
  });
});

describe('adding a passkey to continue', () => {
  it('needs a name, then asks the browser', () => {
    const onAdd = vi.fn();
    renderIn(
      <AddPasskeyView
        product="playground"
        env="production"
        state="idle"
        onAdd={onAdd}
        onCancel={() => {}}
        onSignOut={() => {}}
      />,
    );
    const add = screen.getByRole('button', { name: 'Add a passkey' });
    expect(add.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Name this passkey'), {
      target: { value: ' Work laptop ' },
    });
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith('Work laptop');
  });

  it('waits, and says when it did not work', () => {
    const wait = renderIn(
      <AddPasskeyView
        product="playground"
        env="production"
        state="waiting"
        onAdd={() => {}}
        onCancel={() => {}}
        onSignOut={() => {}}
      />,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    wait.unmount();
    renderIn(
      <AddPasskeyView
        product="playground"
        env="production"
        state="failed"
        suggestedName="Work laptop"
        onAdd={() => {}}
        onCancel={() => {}}
        onSignOut={() => {}}
      />,
    );
    expect(screen.getByText(/The passkey wasn’t added/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('is all translated', () => {
    const { container } = renderIn(
      <AddPasskeyView
        product="playground"
        env="production"
        state="failed"
        onAdd={() => {}}
        onCancel={() => {}}
        onSignOut={() => {}}
      />,
      'en-XA',
    );
    expect(plainEnglish(container, ['playground'])).toEqual([]);
  });
});
