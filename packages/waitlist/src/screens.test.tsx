// The wired screens against a fake API: the launch page joins with the referral code, the source
// and the honeypot; the emailed link shows the place and the link to share, and leaves; the
// console lists, and invites a batch only once the Owner confirms it.
import { createAdmin } from '@buffcore/admin-shell';
import { createAppShell } from '@buffcore/app-shell';
import { configureThemes } from '@buffcore/app-shell/themes';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import adminExtension from './admin/index.ts';
import appExtension, { WaitlistScreen } from './app/index.ts';

const search = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => search.params }));

type Reply = { status?: number; body?: unknown };
type Handlers = Record<string, (body: unknown) => Reply>;

/** A fetch that answers `METHOD /path` from handlers, and records every call. */
function fakeFetch(handlers: Handlers) {
  const calls: { key: string; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body });
    const reply = handlers[key]?.(body) ?? {
      status: 404,
      body: { code: 'not_found', messageKey: 'core.errors.notFound' },
    };
    return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
    });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const TOKEN = '01928c6e-7000-7000-8000-000000000101.abcdefghijklmnopqrstuv';
const STATUS = `GET /v1/ext/waitlist/status/${TOKEN}`;
const LINK = 'https://app.example.test/waitlist?ref=k7m2q9xd';
const status = {
  place: 12,
  waiting: 214,
  referrals: 2,
  referralCode: 'k7m2q9xd',
  referralLink: LINK,
  invited: false,
};

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  search.params = {};
});

function openApp(handlers: Handlers) {
  const api = fakeFetch(handlers);
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: api.fetch },
    product: { name: 'Launchpad', locales: ['en', 'es'] },
    extensions: [appExtension],
    dev: false,
  });
  render(
    <AppShell open>
      <WaitlistScreen productName="Launchpad" />
    </AppShell>,
  );
  return api;
}

describe('the launch page', () => {
  it('joins with no sign-in, carrying the referral code, the source and the honeypot', async () => {
    search.params = { ref: 'k7m2q9xd', src: 'newsletter' };
    const api = openApp({ 'POST /v1/ext/waitlist/join': () => ({ body: { ok: true } }) });
    expect(await screen.findByText('Join the waitlist for Launchpad')).toBeTruthy();
    expect(screen.getByText(/A friend shared their link/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your email address'), {
      target: { value: ' ines@example.test ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Join the waitlist' }));
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/ext/waitlist/join')?.body).toEqual({
      email: 'ines@example.test',
      website: '',
      ref: 'k7m2q9xd',
      src: 'newsletter',
    });
    // Nobody signed in: the page never asked who is here.
    expect(api.calls.some((c) => c.key === 'GET /v1/me')).toBe(false);
  });

  it('says so when too many sign-ups came from one place', async () => {
    openApp({
      'POST /v1/ext/waitlist/join': () => ({
        status: 429,
        body: { code: 'rate_limited', messageKey: 'core.errors.rateLimited' },
      }),
    });
    fireEvent.change(await screen.findByLabelText('Your email address'), {
      target: { value: 'ines@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Join the waitlist' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Check your email')).toBeNull();
  });
});

describe('the status page, from the emailed link', () => {
  it('shows the place and the link to share, copies it, and leaves', async () => {
    search.params = { status: TOKEN };
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const api = openApp({
      [STATUS]: () => ({ body: status }),
      [`DELETE /v1/ext/waitlist/status/${TOKEN}`]: () => ({ body: { ok: true } }),
    });
    expect(await screen.findByText('Number 12')).toBeTruthy();
    expect(screen.getByText(LINK)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(LINK);
    fireEvent.click(screen.getByRole('button', { name: 'Leave the waitlist' }));
    expect(await screen.findByText(/You left the waitlist/)).toBeTruthy();
    expect(api.calls.filter((c) => c.key === STATUS)).toHaveLength(1);
  });

  it('says when their turn has come', async () => {
    search.params = { status: TOKEN };
    openApp({ [STATUS]: () => ({ body: { ...status, place: null, invited: true } }) });
    expect(await screen.findByText('You’re invited')).toBeTruthy();
  });

  it('a link that does not open shows the launch page, saying so', async () => {
    search.params = { status: TOKEN };
    openApp({});
    expect(await screen.findByText('Join the waitlist for Launchpad')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('find');
  });
});

describe('the console', () => {
  const entry = {
    id: '01928c6e-7000-7000-8000-000000000101',
    email: 'ines.moreno@example.test',
    source: 'newsletter',
    referrals: 3,
    joinedAt: '2026-10-21T08:15:00.000Z',
    confirmedAt: '2026-10-21T08:17:00.000Z',
    invitedAt: null,
  };
  const summary = (invited: number) => ({
    waiting: 214 - invited,
    unconfirmed: 37,
    invited,
    sources: [{ source: 'newsletter', joined: 162, invited }],
  });

  const me = {
    user: {
      id: '01928c6e-0000-7000-8000-000000000001',
      name: 'Olivia Owner',
      email: 'owner@example.test',
      emailVerified: true,
      locale: 'en',
      twoFactorEnabled: true,
    },
    operator: { roles: ['owner'], needsTwoFactor: false },
    accounts: [],
  };

  function openConsole(handlers: Handlers) {
    window.history.replaceState(null, '', '/ext/waitlist');
    const api = fakeFetch({ 'GET /v1/me': () => ({ body: me }), ...handlers });
    const Admin = createAdmin({
      apiUrl: 'http://api.test',
      product: {
        name: 'playground',
        buffcore: '0.6.0',
        platforms: ['web'],
        locales: ['en'],
        features: [],
      },
      extensions: [adminExtension],
      fetch: api.fetch,
    });
    render(<Admin />);
    return api;
  }

  it('lists the people and their sources, and invites a batch once the Owner confirms', async () => {
    let invited = 0;
    const api = openConsole({
      'GET /v1/admin/ext/waitlist/summary': () => ({ body: summary(invited) }),
      'GET /v1/admin/ext/waitlist/entries': () => ({ body: { items: [entry], nextCursor: null } }),
      'POST /v1/admin/ext/waitlist/invites': (body) => {
        invited = (body as { count: number }).count;
        return { body: { invited } };
      },
    });
    expect(await screen.findByText('ines.moreno@example.test')).toBeTruthy();
    expect(screen.getAllByText('newsletter').length).toBeGreaterThan(0);
    // Its section and its screen are both "Waitlist": no "Waitlist › Waitlist" trail.
    expect(screen.queryByRole('navigation', { name: 'Where you are' })).toBeNull();
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite 25 people' }));
    // Asked first: nothing is sent until the Owner confirms.
    expect(await screen.findByText(/emails each an invitation/)).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/admin/ext/waitlist/invites')).toBe(false);
    const buttons = screen.getAllByRole('button', { name: 'Invite 25 people' });
    fireEvent.click(buttons.at(-1) as HTMLElement);
    expect(await screen.findByText(/25 people invited/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/admin/ext/waitlist/invites')?.body).toEqual({
      count: 25,
    });
    await waitFor(() =>
      expect(
        api.calls.filter((c) => c.key === 'GET /v1/admin/ext/waitlist/summary').length,
      ).toBeGreaterThan(1),
    );
  });

  it('says when the list cannot be read, and reads it again on retry', async () => {
    let up = false;
    const api = openConsole({
      'GET /v1/admin/ext/waitlist/summary': () =>
        up
          ? { body: summary(0) }
          : { status: 503, body: { code: 'unavailable', messageKey: 'core.errors.unavailable' } },
      'GET /v1/admin/ext/waitlist/entries': () => ({ body: { items: [entry], nextCursor: null } }),
    });
    expect(await screen.findByRole('alert')).toBeTruthy();
    up = true;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('ines.moreno@example.test')).toBeTruthy();
    expect(
      api.calls.filter((c) => c.key === 'GET /v1/admin/ext/waitlist/summary').length,
    ).toBeGreaterThan(1);
  });
});
