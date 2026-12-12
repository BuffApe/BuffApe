// The OAuth consent page at /oauth/consent (v0.6 S21): after sign-in, it names the client and where
// it goes back to, answers with the signed request it was opened with and goes where the server
// says; a sign-in too old to allow it is told to sign in again; a broken link says so.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../test/helpers.tsx';
import { browser, consentRequest } from './OAuthConsent.tsx';

const CLIENT = '01928c6e-0000-7000-8000-000000000020';
const QUERY = `client_id=${CLIENT}&redirect_uri=${encodeURIComponent('http://localhost:33418/callback')}&state=s-1&sig=made-up-signature`;
const BACK = 'http://localhost:33418/callback?code=made-up-code&state=s-1';

const name: Handlers = {
  'GET /v1/auth/oauth2/public-client': () => ({
    body: { client_id: CLIENT, client_name: 'Claude' },
  }),
};

function start(handlers: Handlers, query = QUERY, me: Handlers = {}, root?: string) {
  window.history.replaceState(null, '', `/oauth/consent?${query}`);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }), ...name, ...me, ...handlers });
  const go = vi.spyOn(browser, 'go').mockImplementation(() => {});
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features: ['api-keys', 'mcp-server'], ...(root ? { root } : {}) },
    fetch: api.fetch,
  });
  render(<Admin />);
  return { api, go };
}

afterEach(() => vi.restoreAllMocks());

describe('the OAuth consent page', () => {
  it('names the client and the person, allows it with the signed request, and goes back', async () => {
    const { api, go } = start({
      'POST /v1/auth/oauth2/consent': () => ({ body: { redirect: true, url: BACK } }),
    });
    expect(
      await screen.findByRole('heading', { name: 'Allow Claude to act as you in playground?' }),
    ).toBeTruthy();
    expect(screen.getByText(/signed in as Olivia Owner \(owner@example.test\)/)).toBeTruthy();
    expect(screen.getByText('localhost:33418')).toBeTruthy();
    // Not the console: no rail.
    expect(screen.queryByRole('navigation', { name: 'Console' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(BACK));
    const sent = api.calls.find((c) => c.key === 'POST /v1/auth/oauth2/consent');
    expect(sent?.body).toEqual({ accept: true, oauth_query: QUERY });
    expect(api.calls.find((c) => c.key === 'GET /v1/auth/oauth2/public-client')).toBeTruthy();
  });

  it('denies it the same way', async () => {
    const { api, go } = start({
      'POST /v1/auth/oauth2/consent': () => ({ body: { url: `${BACK}&error=access_denied` } }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(`${BACK}&error=access_denied`));
    const sent = api.calls.find((c) => c.key === 'POST /v1/auth/oauth2/consent');
    expect(sent?.body).toEqual({ accept: false, oauth_query: QUERY });
  });

  it('tells a sign-in too old to allow it to sign in again, and goes nowhere', async () => {
    const { go } = start({
      'POST /v1/auth/oauth2/consent': () => ({
        status: 403,
        body: { code: 'NOT_AN_OPERATOR', message: 'Only staff …' },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Allow' }));
    expect(await screen.findByText(/sign in again with your password/)).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Allow' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('signs in first when signed out, then asks', async () => {
    let signedIn = false;
    start(
      {
        'POST /v1/auth/sign-in/email': () => {
          signedIn = true;
          return { body: { token: 't' } };
        },
      },
      QUERY,
      {
        'GET /v1/me': () =>
          signedIn
            ? { body: owner }
            : {
                status: 401,
                body: { code: 'unauthorized', messageKey: 'core.errors.unauthorized' },
              },
      },
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'owner@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'made-up-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { name: 'Allow Claude to act as you in playground?' }),
    ).toBeTruthy();
  });

  it('says a link that names no client, or one not registered, doesn’t work', async () => {
    const { go } = start({}, `client_id=${CLIENT}&redirect_uri=x`);
    expect(await screen.findByRole('heading', { name: "This link doesn't work" })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the console' }));
    expect(go).toHaveBeenCalledWith('/');
  });

  it("goes to the console at /app when a package answers the product's root", async () => {
    const { go } = start({}, `client_id=${CLIENT}&redirect_uri=x`, {}, 'site');
    expect(await screen.findByRole('heading', { name: "This link doesn't work" })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the console' }));
    expect(go).toHaveBeenCalledWith('/app');
  });

  it('says a client the server doesn’t know doesn’t work', async () => {
    start({
      'GET /v1/auth/oauth2/public-client': () => ({
        status: 404,
        body: { error: 'not_found', error_description: 'client not found' },
      }),
    });
    expect(await screen.findByRole('heading', { name: "This link doesn't work" })).toBeTruthy();
  });

  it('reads the request from the address', () => {
    expect(consentRequest(`?${QUERY}`)).toEqual({
      query: QUERY,
      clientId: CLIENT,
      host: 'localhost:33418',
    });
    expect(consentRequest(QUERY.replace('&sig=made-up-signature', ''))).toBeNull();
    expect(consentRequest('client_id=c&redirect_uri=not%20a%20url&sig=s')).toBeNull();
  });
});
