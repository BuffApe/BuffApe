import { getMe } from '@buffcore/contracts/identity';
import {
  askDeletion,
  askExport,
  cancelPrivacyRequest,
  listPrivacyRequests,
  type PrivacyRequest,
} from '@buffcore/contracts/privacy';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCOUNT, ME, ME_ID, refusal, routeApi, showScreen } from '../../test/route-api.tsx';
import { configureThemes } from '../themes.ts';
import { PrivacyScreen } from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const id = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const last = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement;
const wait = { timeout: 5000 };
const DAY = 86_400_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

const request = (
  n: number,
  type: PrivacyRequest['type'],
  status: PrivacyRequest['status'],
  extra: Partial<PrivacyRequest> = {},
): PrivacyRequest => ({
  id: id(n),
  type,
  accountId: ACCOUNT,
  profileId: null,
  status,
  askedBy: ME_ID,
  askedByKind: 'member',
  askedAt: iso(-DAY),
  holdUntil: null,
  expiresAt: null,
  endedAt: null,
  ...extra,
});

/** A privacy screen against requests held here; `fresh` says whether the sign-in is recent. */
function setup(
  start: PrivacyRequest[] = [],
  options: { fresh?: boolean; raw?: Record<string, () => Response> } = {},
) {
  let items = [...start];
  let fresh = options.fresh ?? true;
  let signedIn = true;
  const add = (row: PrivacyRequest) => {
    items = [row, ...items];
    return { body: row };
  };
  const api = routeApi(
    [
      [getMe, () => (signedIn ? { body: ME } : refusal(401, 'unauthenticated'))],
      [listPrivacyRequests, () => ({ body: { items, nextCursor: null } })],
      [
        askExport,
        () => (fresh ? add(request(500, 'export', 'waiting')) : refusal(403, 'sign_in_again')),
      ],
      [
        askDeletion,
        ({ body }) => {
          expect(body).toEqual({});
          return fresh
            ? add(request(501, 'deletion', 'waiting', { holdUntil: iso(7 * DAY) }))
            : refusal(403, 'sign_in_again');
        },
      ],
      [
        cancelPrivacyRequest,
        ({ params }) => {
          const row = items.find((r) => r.id === params.requestId);
          if (row?.status !== 'waiting') return refusal(409, 'not_cancellable');
          row.status = 'cancelled';
          return { body: row };
        },
      ],
    ],
    {
      ...options.raw,
      'POST /v1/auth/sign-out': () => {
        signedIn = false;
        return new Response('{}');
      },
      'POST /v1/auth/sign-in/email': () => {
        signedIn = true;
        fresh = true;
        return new Response('{"token":"t"}');
      },
    },
  );
  showScreen(api, <PrivacyScreen holdDays={7} onBack={vi.fn()} />);
  return { api, set: (next: PrivacyRequest[]) => (items = next) };
}

describe('PrivacyScreen', () => {
  it('asks for a copy, which is then being made', async () => {
    const { api } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a copy' }));
    await screen.findByText('Being made', {}, wait);
    expect(api.called(askExport)[0]?.params).toEqual({ accountId: ACCOUNT });
  });

  it('downloads a ready copy signed in, and an expired one asks again', async () => {
    const createObjectURL = vi.fn(() => 'blob:zip');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    let gone = false;
    const path = `/v1/privacy/requests/${id(600)}/download`;
    const { set } = setup([request(600, 'export', 'ready', { expiresAt: iso(3 * DAY) })], {
      raw: {
        [`GET ${path}`]: () =>
          gone
            ? new Response(JSON.stringify({ code: 'export_expired' }), { status: 410 })
            : new Response(new Uint8Array([80, 75, 3, 4])),
      },
    });
    await screen.findByText(/Your copy is ready/, {}, wait);
    fireEvent.click(button('Download'));
    await waitFor(() => expect(click).toHaveBeenCalledOnce(), wait);
    expect(createObjectURL).toHaveBeenCalledOnce();

    gone = true;
    set([request(600, 'export', 'expired', { expiresAt: iso(-DAY) })]);
    fireEvent.click(button('Download'));
    await screen.findByText(/Your last copy could be downloaded until/, {}, wait);
    button('Ask for a copy');
    click.mockRestore();
  });

  it('deletes the account only after asking, then offers to keep it', async () => {
    const { api } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the account' }));
    screen.getByText('Delete the account?');
    expect(api.called(askDeletion)).toHaveLength(0);
    fireEvent.click(last('Delete'));
    await screen.findByText(/This account will be deleted on/, {}, wait);
    expect(api.called(askDeletion)[0]?.params).toEqual({ accountId: ACCOUNT });

    fireEvent.click(button('Keep the account'));
    await waitFor(() => expect(screen.queryByText(/will be deleted on/)).toBeNull(), wait);
    expect(api.called(cancelPrivacyRequest)[0]?.params).toEqual({ requestId: id(501) });
  });

  it("a hold that's over can't be cancelled: the screen reads where it stands", async () => {
    const held = request(700, 'deletion', 'waiting', { holdUntil: iso(DAY) });
    const { api, set } = setup([held]);
    await screen.findByText(/This account will be deleted on/, {}, wait);
    set([{ ...held, status: 'done' }]);
    fireEvent.click(button('Keep the account'));
    await waitFor(() => expect(screen.queryByText(/will be deleted on/)).toBeNull(), wait);
    expect(api.called(listPrivacyRequests).length).toBeGreaterThan(1);
  });

  it('sign_in_again offers to sign in again, which signs out to the sign-in screen', async () => {
    setup([], { fresh: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the account' }));
    fireEvent.click(last('Delete'));
    await screen.findByText('Sign in again first', {}, wait);
    expect(screen.queryByText('Delete the account?')).toBeNull();
    fireEvent.click(button('Not now'));
    expect(screen.queryByText('Sign in again first')).toBeNull();

    fireEvent.click(button('Ask for a copy'));
    await screen.findByText('Sign in again first', {}, wait);
    // The copy didn't fail: it still offers to ask.
    screen.getByText(/Everything this account holds/);
    fireEvent.click(button('Sign in'));
    // Signed out, the shell shows sign-in; signed in again, the screen is back and asking works.
    fireEvent.change(await screen.findByLabelText('Email', {}, wait), {
      target: { value: 'ana@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-test-password' } });
    fireEvent.click(button('Sign in'));
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a copy' }, wait));
    await screen.findByText('Being made', {}, wait);
  });
});
