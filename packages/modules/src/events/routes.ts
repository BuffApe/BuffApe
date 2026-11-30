import { trackEvents } from '@buffcore/contracts/events';
import { handle } from '@buffcore/server';
import { insertEvents } from './service.ts';

// The apps' own events: a profile they name is the event's subject (the SDK's tracker says
// `profileId` until it sends a subject), their app install's ID the prop `deviceId`.
export const routes = [
  handle(trackEvents, async ({ body }, ctx) =>
    insertEvents(
      ctx,
      body.events.map((e) => ({
        id: e.id,
        name: e.name,
        at: new Date(e.at),
        props: e.props,
        subject: e.profileId ? { type: 'profile', id: e.profileId } : undefined,
        sessionId: e.sessionId,
        deviceId: e.deviceId,
        surface: e.app.surface,
        appVersion: e.app.version,
        platform: e.app.platform,
        locale: e.app.locale,
      })),
    ),
  ),
];
