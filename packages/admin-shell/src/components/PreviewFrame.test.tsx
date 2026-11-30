// The embedded preview: a token from the API, the app in an iframe with the token in the fragment.
import { createClient } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContext, type AdminContextValue } from '../admin-context.ts';
import {
  fakeFetch,
  type Handlers,
  owner,
  plainEnglish,
  product,
  renderIn,
} from '../test/helpers.tsx';
import { PreviewFrame, type PreviewFrameProps } from './PreviewFrame.tsx';

const SET = '01928c6e-0000-7000-8000-000000000033';
const PROFILE = '01928c6e-0000-7000-8000-000000000023';

function show(
  props: PreviewFrameProps,
  handlers: Handlers,
  { appUrl = 'http://app.test/', locale = 'en' } = {},
) {
  const api = fakeFetch(handlers);
  const admin: AdminContextValue = {
    api: createClient({ baseUrl: 'http://api.test', fetch: api.fetch }),
    product,
    environment: 'development',
    ...(appUrl ? { appUrl } : {}),
    contentKinds: {},
    people: { accountTabs: [], profileTabs: [] },
    inboxKinds: {},
    overview: [],
    me: owner,
    signOut: async () => undefined,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderIn(
    <QueryClientProvider client={queryClient}>
      <AdminContext.Provider value={admin}>
        <PreviewFrame {...props} />
      </AdminContext.Provider>
    </QueryClientProvider>,
    locale,
  );
  return { ...api, view };
}

/** A token endpoint that hands out `tok-1`, `tok-2`, … */
const minting = () => {
  let n = 0;
  return {
    'POST /v1/admin/preview-tokens': () => ({
      body: { token: `tok-${++n}`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() },
    }),
  };
};

const iframe = () => screen.getByTitle('Preview of the app') as HTMLIFrameElement;

afterEach(() => vi.useRealTimers());

describe('PreviewFrame', () => {
  it('asks for a token for the set and test profile, and hands it to the app as the frame’s name', async () => {
    const api = show({ setId: SET, profileId: PROFILE, path: '/settings' }, minting());
    await waitFor(() => expect(iframe().name).toBe('ape-preview:tok-1'));
    const [call] = api.calls;
    expect(call?.key).toBe('POST /v1/admin/preview-tokens');
    expect(call?.body).toEqual({ setId: SET, profileId: PROFILE });
    // The address never carries the token.
    expect(iframe().src).toBe('http://app.test/settings');
    expect(iframe().dataset.frame).toBe('phone');

    // The device switch resizes the frame and keeps the same page and token.
    const before = iframe();
    fireEvent.change(screen.getByLabelText('Device'), { target: { value: 'tablet' } });
    expect(iframe().dataset.frame).toBe('tablet');
    expect(iframe()).toBe(before);
    expect(api.calls).toHaveLength(1);
  });

  it('starts on a tablet when asked, at the app’s start, with no set or profile', async () => {
    const api = show({ device: 'tablet' }, minting());
    await waitFor(() => expect(iframe().name).toBe('ape-preview:tok-1'));
    expect(iframe().src).toBe('http://app.test/');
    expect(iframe().dataset.frame).toBe('tablet');
    expect(api.calls[0]?.body).toEqual({});
  });

  it('renews the token before its 15 minutes end, and the app opens again with the new one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = show({}, minting());
    await waitFor(() => expect(iframe().name).toBe('ape-preview:tok-1'));
    const first = iframe();
    await act(() => vi.advanceTimersByTimeAsync(12 * 60_000));
    expect(api.calls).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(iframe().name).toBe('ape-preview:tok-2'));
    expect(iframe()).not.toBe(first);
    expect(api.calls).toHaveLength(2);
  });

  it('says what is missing when the console has no app address, and asks for no token', () => {
    const api = show({}, minting(), { appUrl: '' });
    expect(
      screen.getByText("The preview needs the app's address: pass appUrl to createAdmin."),
    ).toBeTruthy();
    expect(api.calls).toEqual([]);
  });

  it('shows a refusal in the operator’s words, with a retry', async () => {
    show(
      { profileId: PROFILE },
      {
        'POST /v1/admin/preview-tokens': () => ({
          status: 400,
          body: { code: 'preview_profile', messageKey: 'core.errors.badRequest', requestId: 'r-1' },
        }),
      },
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTitle('Preview of the app')).toBeNull();
  });

  it('has no hard-coded words (en-XA)', async () => {
    const { view } = show({}, minting(), { locale: 'en-XA' });
    await waitFor(() => expect(view.container.querySelector('iframe')).toBeTruthy());
    expect(plainEnglish(view.container)).toEqual([]);
  });
});
