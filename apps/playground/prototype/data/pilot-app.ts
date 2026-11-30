// Made-up data for the app, sign-in and People scenes (version P3): the Rivera family of the v0.5
// scenes (Ana confirmed her address, Luis hasn't yet; Mia is a profile), a report being written and
// a maintenance window. Every name, address and ID is invented.
import type { AccountDetail } from '@buffcore/contracts/identity';
import type { Profile } from '@buffcore/contracts/profiles';

export const email = 'ana.rivera@example.test';
export const operatorEmail = 'sam.okafor@example.test';

/** The sign-in library's shortest password (`minPasswordLength`). */
export const minLength = 10;

export const account: AccountDetail = {
  id: '01JA7Q2F4M8K3N5P6R7S8T9V0W',
  displayId: 'ACC-4F7Q2',
  kind: 'default',
  createdAt: '2026-09-01T16:18:00Z',
  timeZone: 'America/Mexico_City',
  defaultLocale: 'es',
  members: [
    {
      userId: 'usr-ana',
      name: 'Ana Rivera',
      email,
      emailVerified: true,
      role: 'owner',
      isPrimary: true,
    },
    {
      userId: 'usr-luis',
      name: 'Luis Rivera',
      email: 'luis.rivera@example.test',
      emailVerified: false,
      role: 'owner',
      isPrimary: false,
    },
  ],
};

/** Luis hasn't confirmed his address yet. */
export const unconfirmed = ['usr-luis'];

export const profile: Profile = {
  id: '01JA7Q2F4M8K3N5P6R7S8T9V1X',
  displayId: 'PRF-8M2KD',
  accountId: account.id,
  displayName: 'Mia',
  locale: 'es',
  settings: {},
  isTest: false,
  createdAt: '2026-09-02T17:44:00Z',
};

export const pausedAt = '2026-10-12T19:20:00Z';

/** When the Owner expects the apps back, picked in the switch's confirm. */
export const backBy = '2026-10-14T15:00:00Z';

/** BuffCore's one category. */
export const categories = ['problem'];
/** A product's own categories, named in the playground's catalog (as P1's inbox shows them). */
export const productCategories = ['problem', 'felt_wrong', 'question'];

export const reportText =
  'The page with my notes went blank after I saved one. I closed the app and opened it again, and the note was there, but the page was still blank.';
