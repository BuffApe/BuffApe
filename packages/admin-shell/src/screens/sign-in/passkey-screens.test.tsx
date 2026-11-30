// The passkey containers wired to W16's views, in the console: signing in with a passkey, getting
// back in after losing every one, adding one before the console opens, "Your sign-in", and an
// Owner's reset. The browser's WebAuthn prompt is a stand-in; the API is a fake.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../test/helpers.tsx';

const unauthenticated = {
  status: 401,
  body: { code: 'unauthenticated', messageKey: 'core.errors.unauthenticated' },
};
const options = { challenge: 'abc' };
const required = { ...product, signIn: { operators: { passkeys: 'require' as const } } };

/** The browser's prompt: it answers, or the person closes its window. */
const prompt = { closed: false };
beforeEach(() => {
  prompt.closed = false;
  const answer = async () => {
    if (prompt.closed) throw new DOMException('closed', 'NotAllowedError');
    return { toJSON: () => ({ id: 'credential-1', type: 'public-key' }) };
  };
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { get: vi.fn(answer), create: vi.fn(answer) },
  });
  vi.stubGlobal('PublicKeyCredential', {
    parseRequestOptionsFromJSON: (o: unknown) => o,
    parseCreationOptionsFromJSON: (o: unknown) => o,
  });
});
afterEach(() => vi.unstubAllGlobals());

function start(handlers: Handlers, path = '/operations/errors', p = product) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch({
    'GET /v1/admin/errors': () => ({ body: { items: [], nextCursor: null } }),
    ...handlers,
  });
  const Admin = createAdmin({ apiUrl: 'http://api.test', product: p, fetch: api.fetch });
  render(<Admin />);
  return api;
}

describe('the sign-in container', () => {
  it('signs in with a passkey beside the password, and says when the window was closed', async () => {
    let signedIn = false;
    const api = start({
      'GET /v1/me': () => (signedIn ? { body: owner } : unauthenticated),
      'GET /v1/auth/passkey/generate-authenticate-options': () => ({ body: options }),
      'POST /v1/auth/passkey/verify-authentication': () => {
        signedIn = true;
        return { body: { session: {}, user: {} } };
      },
    });
    expect(await screen.findByLabelText('Password')).toBeTruthy();
    prompt.closed = true;
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
    expect(await screen.findByText('No passkey was used')).toBeTruthy();

    prompt.closed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Errors' })).toBeTruthy();
    const verify = api.calls.find((c) => c.key === 'POST /v1/auth/passkey/verify-authentication');
    expect(verify?.body).toEqual({ response: { id: 'credential-1', type: 'public-key' } });
  });

  it('with passkeys required, gets back in with the password and a backup code', async () => {
    let signedIn = false;
    const api = start(
      {
        'GET /v1/me': () => (signedIn ? { body: owner } : unauthenticated),
        'POST /v1/auth/sign-in/email': () => ({ body: { twoFactorRedirect: true } }),
        'POST /v1/auth/two-factor/verify-backup-code': () => {
          signedIn = true;
          return { body: { token: 't' } };
        },
      },
      '/operations/errors',
      required,
    );
    expect(await screen.findByRole('button', { name: 'Sign in with a passkey' })).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lost your passkey?' }));
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'owner@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw-1234567890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('Backup code'), {
      target: { value: 'aaaaa-11111' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Errors' })).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/auth/two-factor/verify-totp')).toBe(false);
  });
});

describe('the passkey gate', () => {
  it('shows only "Add a passkey" while one is needed, then opens the console', async () => {
    let added = false;
    const api = start(
      {
        'GET /v1/me': () => ({
          body: added ? owner : { ...owner, operator: { ...owner.operator, passkeyNeeded: true } },
        }),
        'GET /v1/auth/passkey/generate-register-options': () => ({ body: options }),
        'POST /v1/auth/passkey/verify-registration': () => {
          added = true;
          return { body: { id: 'pk1', name: 'Work laptop' } };
        },
      },
      '/operations/errors',
      required,
    );
    expect(await screen.findByRole('heading', { name: 'Add a passkey to continue' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Console' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Name this passkey'), {
      target: { value: ' Work laptop ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Errors' })).toBeTruthy();
    const verify = api.calls.find((c) => c.key === 'POST /v1/auth/passkey/verify-registration');
    expect(verify?.body).toMatchObject({ name: 'Work laptop' });
  });
});

describe('Your sign-in', () => {
  const laptop = {
    id: 'pk1',
    name: 'Work laptop',
    createdAt: '2026-10-01T10:00:00.000Z',
    lastUsedAt: null,
  };

  it('opens from the operator menu, adds a passkey and asks before removing one', async () => {
    let passkeys = [laptop];
    const api = start({
      'GET /v1/me': () => ({ body: owner }),
      'GET /v1/admin/me/sign-in': () => ({
        body: { policy: 'offer', twoFactor: { enabled: true, backupCodesLeft: 8 }, passkeys },
      }),
      'GET /v1/auth/passkey/generate-register-options': () => ({ body: options }),
      'POST /v1/auth/passkey/verify-registration': () => {
        passkeys = [...passkeys, { ...laptop, id: 'pk2', name: 'Phone' }];
        return { body: { id: 'pk2', name: 'Phone' } };
      },
      'DELETE /v1/admin/me/passkeys/pk1': () => {
        passkeys = passkeys.filter((p) => p.id !== 'pk1');
        return { body: { ok: true } };
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Olivia Owner/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Your sign-in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Your sign-in' })).toBeTruthy();
    expect(await screen.findByText('Work laptop')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }));
    fireEvent.change(await screen.findByLabelText('Name this passkey'), {
      target: { value: 'Phone' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    expect(await screen.findByText(/“Phone” was added/)).toBeTruthy();
    expect(await screen.findByText('Phone')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Work laptop' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('You keep 1 other passkey.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove passkey' }));
    expect(await screen.findByText('“Work laptop” was removed.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'DELETE /v1/admin/me/passkeys/pk1')).toBe(true);
  });
});

describe('Operators, with passkeys required', () => {
  it("lets an Owner reset another operator's sign-in, after asking", async () => {
    const ana = {
      userId: '01928c6e-0000-7000-8000-000000000003',
      name: 'Ana Support',
      email: 'ana@example.test',
      roles: ['support'],
      status: 'active',
      twoFactorEnabled: true,
      lastActiveAt: null,
    };
    const api = start(
      {
        'GET /v1/me': () => ({ body: owner }),
        'GET /v1/admin/operators': () => ({
          body: {
            items: [ana],
            availableRoles: ['owner', 'support'],
            passkeyCounts: { [ana.userId]: 2 },
          },
        }),
        [`POST /v1/admin/operators/${ana.userId}/reset-sign-in`]: () => ({ body: { ok: true } }),
      },
      '/admin/operators',
      required,
    );
    fireEvent.click(await screen.findByText('Ana Support'));
    expect(await screen.findByText('2 passkeys')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reset sign-in' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset sign-in' }));
    expect(await screen.findByText('Ana Support’s sign-in was reset.')).toBeTruthy();
    await waitFor(() =>
      expect(
        api.calls.some((c) => c.key === `POST /v1/admin/operators/${ana.userId}/reset-sign-in`),
      ).toBe(true),
    );
  });
});
