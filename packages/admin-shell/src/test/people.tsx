// Test data and a console runner for the People screens.
import type { AccountDetail, AccountRow } from '@buffcore/contracts/identity';
import type { Profile, ProfileRow } from '@buffcore/contracts/profiles';
import { render } from '@testing-library/react';
import { type AdminOptions, createAdmin } from '../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from './helpers.tsx';

export const account: AccountDetail = {
  id: '01928c6e-0000-7000-8000-0000000000a1',
  displayId: 'A-SEED01',
  kind: 'default',
  createdAt: '2026-10-01T09:30:00.000Z',
  timeZone: 'America/New_York',
  defaultLocale: 'en',
  members: [
    {
      userId: '01928c6e-0000-7000-8000-0000000000b1',
      name: 'Mia Member',
      email: 'mia@example.test',
      emailVerified: true,
      role: 'owner',
      isPrimary: true,
    },
    {
      userId: '01928c6e-0000-7000-8000-0000000000b2',
      name: 'Max Member',
      email: 'max@example.test',
      emailVerified: false,
      role: 'caregiver',
      isPrimary: false,
    },
  ],
};

export const accountRow: AccountRow = {
  id: account.id,
  displayId: account.displayId,
  kind: account.kind,
  createdAt: account.createdAt,
  memberCount: account.members.length,
};

export const profile: Profile = {
  id: '01928c6e-0000-7000-8000-0000000000c1',
  displayId: 'L-SEED01',
  accountId: account.id,
  displayName: 'Zoe Learner',
  locale: 'es',
  settings: { avatar: 'owl', minutes: 20, tags: ['a', 'b'] },
  isTest: false,
  createdAt: '2026-10-02T10:00:00.000Z',
};

export const testProfile: Profile = {
  id: '01928c6e-0000-7000-8000-0000000000c2',
  displayId: 'L-TEST01',
  accountId: null,
  displayName: 'Tess Tester',
  locale: 'en',
  settings: {},
  isTest: true,
  createdAt: '2026-10-03T11:00:00.000Z',
};

export const row = ({ settings: _settings, ...rest }: Profile): ProfileRow => rest;

export const page = <T,>(items: T[], nextCursor: string | null = null) => ({
  body: { items, nextCursor },
});

/** Every URL the console asked for, newest last: handlers read the query from the latest. */
export const urls: string[] = [];
export const query = (name: string) =>
  new URL(urls.at(-1) ?? '', 'http://x').searchParams.get(name);

/** Run the console as the owner on one People screen (the address decides which). */
export function startConsole(
  handlers: Handlers,
  path: string,
  options: Partial<AdminOptions> & { features?: string[] } = {},
) {
  const { features = [], ...rest } = options;
  urls.length = 0;
  window.history.replaceState(null, '', path);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }), ...handlers });
  const fetch = ((url: string, init?: RequestInit) => {
    // The console's kill-switch banner reads beside every screen; it is not the screen's read.
    if (!String(url).includes('/v1/admin/ops/switches')) urls.push(String(url));
    return api.fetch(url, init);
  }) as typeof globalThis.fetch;
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features },
    fetch,
    ...rest,
  });
  render(<Admin />);
  return api;
}
