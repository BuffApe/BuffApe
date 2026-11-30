import type { RouteDef } from '@buffcore/contracts';
import {
  adminGetProfile,
  adminListProfiles,
  createProfile,
  createTestProfile,
  listProfiles,
  pauseProfile,
  resumeProfile,
  updateProfile,
} from '@buffcore/contracts/profiles';
import { type BoundRoute, handle } from '@buffcore/server';
import { describePause, describeResume, pause, resume } from './access.ts';
import { openProfile, searchProfiles } from './admin.ts';
import * as profiles from './service.ts';

export const routes = [
  handle(listProfiles, ({ params, query }, ctx) =>
    profiles.listForAccount(ctx, params.accountId, query.cursor, query.limit),
  ),
  handle(createProfile, ({ params, body }, ctx) =>
    profiles.createForAccount(ctx, params.accountId, body),
  ),
  handle(updateProfile, ({ params, body }, ctx) =>
    profiles.updateProfile(ctx, params.profileId, body),
  ),
  handle(adminListProfiles, ({ query }, ctx) => searchProfiles(ctx, query)),
  handle(adminGetProfile, ({ params }, ctx) => openProfile(ctx, params.profileId)),
  handle(createTestProfile, ({ body }, ctx) => profiles.createTest(ctx, body)),
  handle(pauseProfile, ({ params }, ctx) => pause(ctx, params.profileId), {
    describe: describePause,
  }),
  handle(resumeProfile, ({ params }, ctx) => resume(ctx, params.profileId), {
    describe: describeResume,
  }),
];

/** Settings-bearing responses carry the product's kind; list summaries and access do not. */
export function profileRoutes(settingsKind?: string): BoundRoute[] {
  if (!settingsKind) return routes;
  const withSettings = new Set<RouteDef>([
    listProfiles,
    createProfile,
    updateProfile,
    adminGetProfile,
    createTestProfile,
  ]);
  return routes.map((handler) =>
    withSettings.has(handler.route)
      ? {
          ...handler,
          route: {
            ...handler.route,
            carries: [...new Set([...(handler.route.carries ?? []), settingsKind])],
          },
        }
      : handler,
  );
}
