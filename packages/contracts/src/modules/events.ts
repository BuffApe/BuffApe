import { z } from 'zod';
import { zId, zLocale } from '../common.ts';
import { route } from '../route.ts';

/** Props are IDs, enums, numbers and booleans. Never free text from people. */
export const EventProps = z.record(
  z.string().max(64),
  z.union([z.string().max(64), z.number(), z.boolean()]),
);

export const ClientEvent = z.object({
  /** Made on the client (UUIDv7), so retries don't duplicate. */
  id: zId,
  name: z.string().regex(/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/, 'object_action, in snake_case'),
  at: z.iso.datetime(),
  sessionId: zId.optional(),
  deviceId: zId.optional(),
  /** Read as the event's subject: kept until the tracker's screens' prototype. */
  profileId: zId.optional(),
  app: z.object({
    surface: z.string().max(32),
    version: z.string().max(32),
    platform: z.enum(['web', 'ios', 'android', 'admin', 'site', 'api']),
    locale: zLocale,
  }),
  props: EventProps.default({}),
});
export type ClientEvent = z.infer<typeof ClientEvent>;

export const trackEvents = route({
  method: 'POST',
  path: '/v1/events',
  access: 'public',
  body: z.object({ events: z.array(ClientEvent).min(1).max(100) }),
  response: z.object({ accepted: z.number(), rejected: z.number() }),
  name: 'track_events',
  description:
    'Record a batch of typed usage events. Unknown names and invalid props are rejected and counted.',
  closedBecause: 'Client telemetry ingestion',
});
