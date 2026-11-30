import { z } from 'zod';
import { cursorQuery, page, zId, zLocale } from '../common.ts';
import { route } from '../route.ts';

/** The product's own settings, checked on the server by the product's Zod schema. */
const Settings = z.record(z.string(), z.unknown());

/** A managed profile: a person without credentials, in one account (a test profile has none). */
export const Profile = z.object({
  id: zId,
  displayId: z.string(),
  accountId: zId.nullable(),
  displayName: z.string(),
  locale: z.string(),
  settings: Settings,
  isTest: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type Profile = z.infer<typeof Profile>;

/**
 * A profile as the Owner opens it: also since when it is paused (v0.6), null while active. While
 * paused no device can act as it (`403 profile_paused`) and no new live session starts for it.
 */
export const AdminProfile = Profile.extend({ pausedAt: z.iso.datetime().nullable() });
export type AdminProfile = z.infer<typeof AdminProfile>;

/** A row in the admin list: no settings (opening a profile is the audited read). */
export const ProfileRow = Profile.omit({ settings: true });
export type ProfileRow = z.infer<typeof ProfileRow>;

const displayName = z.string().trim().min(1).max(60);

/** Lists page by ID, so a cursor is an ID. */
const listQuery = cursorQuery.extend({ cursor: zId.optional() });

export const listProfiles = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/profiles',
  params: z.object({ accountId: zId }),
  query: listQuery,
  response: page(Profile),
  name: 'list_account_profiles',
  description: "The managed profiles of one of the signed-in member's accounts, oldest first.",
  closedBecause: "A person's app session",
});

export const createProfile = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/profiles',
  params: z.object({ accountId: zId }),
  body: z.object({
    displayName,
    locale: zLocale.optional(),
    settings: Settings.optional(),
  }),
  response: Profile,
  name: 'create_profile',
  description:
    "Add a managed profile to one of the signed-in member's accounts. The language defaults to the account's; settings are checked by the product's schema.",
  closedBecause: "A person's app session",
});

export const updateProfile = route({
  method: 'PATCH',
  path: '/v1/profiles/:profileId',
  params: z.object({ profileId: zId }),
  body: z.object({
    displayName: displayName.optional(),
    locale: zLocale.optional(),
    settings: Settings.optional(),
  }),
  response: Profile,
  name: 'update_profile',
  description:
    "Change a managed profile in the signed-in member's account. Settings given here are merged into the current ones (one level) and the result is checked by the product's schema.",
  closedBecause: "A person's app session",
});

export const adminListProfiles = route({
  method: 'GET',
  path: '/v1/admin/profiles',
  query: listQuery.extend({
    q: z.string().trim().min(1).max(100).optional(),
    accountId: zId.optional(),
    test: z.enum(['only', 'exclude']).optional(),
  }),
  response: page(ProfileRow),
  roles: ['owner'],
  name: 'list_profiles',
  description:
    'Search managed profiles by name or display ID, filter by account or by test profiles, newest first.',
  closedBecause: "An operator's console action",
});

export const adminGetProfile = route({
  method: 'GET',
  path: '/v1/admin/profiles/:profileId',
  params: z.object({ profileId: zId }),
  response: AdminProfile,
  roles: ['owner'],
  name: 'get_profile',
  audit: 'sensitive-read',
  description: 'Open one managed profile with its settings. A named sensitive read: audited.',
  closedBecause: "An operator's console action",
});

export const createTestProfile = route({
  method: 'POST',
  path: '/v1/admin/profiles/test',
  body: z.object({
    displayName,
    locale: zLocale.optional(),
    settings: Settings.optional(),
  }),
  response: Profile,
  roles: ['owner'],
  name: 'create_test_profile',
  action: { risk: 'low' },
  description:
    'Create a test profile with no account, for trying the product with synthetic data only.',
  closedBecause: "An operator's console action",
});

/** What pausing or resuming answers: only the access, never the profile's name or settings. */
export const ProfileAccess = z.object({ pausedAt: z.iso.datetime().nullable() });
export type ProfileAccess = z.infer<typeof ProfileAccess>;

/** The error a request acting as a paused profile meets (the app shows the paused notice). */
export const PROFILE_PAUSED = 'profile_paused';

export const pauseProfile = route({
  method: 'POST',
  path: '/v1/admin/profiles/:profileId/pause',
  params: z.object({ profileId: zId }),
  response: ProfileAccess,
  roles: ['owner'],
  name: 'pause_profile',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
  description:
    'Pause a managed profile until it is resumed: no device can act as it and no new live session starts for it. Nothing is deleted. Pausing a paused profile keeps the time it was first paused.',
});

export const resumeProfile = route({
  method: 'POST',
  path: '/v1/admin/profiles/:profileId/resume',
  params: z.object({ profileId: zId }),
  response: ProfileAccess,
  roles: ['owner'],
  name: 'resume_profile',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
  description:
    "Resume a paused managed profile: the account's devices can act as it again, at once.",
});
