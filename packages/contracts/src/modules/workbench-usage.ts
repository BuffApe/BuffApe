import { z } from 'zod';

/**
 * Usage sharing in the studio (C7's routes, C8's page). `GET /api/usage` reads the answer, the
 * off switches and the log's tail; `POST /api/usage` records one of the person's acts. The page
 * hands its copy of the install ID to `POST /api/usage/install`, which settles the two copies
 * and answers the one to keep. Only the local `ape` server sends to the project's home.
 */
export const usageApi = '/api/usage';
export const usageInstallApi = '/api/usage/install';
/** C8: the studio's own events (`POST`, `{ name, props }`), checked and recorded by the server. */
export const usageEventApi = '/api/usage/event';
/** C8: the whole log kept on this computer, as `ape usage log --json` prints it (the page's Export). */
export const usageLogApi = '/api/usage/log';

export const usageEntry = z.object({
  name: z.string(),
  at: z.string(),
  props: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  /** `queued` until the home took it, `dropped` when it couldn't go within a day. */
  state: z.enum(['queued', 'sent', 'dropped']),
});

export const usageInstall = z.object({ id: z.uuid(), since: z.iso.datetime() });

export const usageReply = z.object({
  /** The person's answer: null until asked. */
  answer: z.enum(['on', 'off']).nullable(),
  /** Events are being sent: the answer is on and no switch below is set. */
  sharing: z.boolean(),
  /** The switches that send nothing whatever the answer (`DO_NOT_TRACK`, `APE_USAGE`, `CI`, `APE_COMMUNITY_URL`). */
  off: z.array(z.enum(['DO_NOT_TRACK', 'APE_USAGE', 'CI', 'APE_COMMUNITY_URL'])),
  /** The log's last entries, oldest first. */
  log: z.array(usageEntry),
  sent: z.number().int(),
  queued: z.number().int(),
  /** C8: the studio shows the ask now (no answer yet, no off switch, not put off this week). */
  ask: z.boolean(),
  /** C8: the package's sample, for the ask. */
  sample: z.array(usageEntry.omit({ state: true })),
  /** C8: the list of events at this release's tag; null when the package names no repository. */
  eventsUrl: z.string().nullable(),
  /** After `reset` or `forget`: the new install ID; the page replaces its copy with it. */
  install: usageInstall.optional(),
});
export type UsageReply = z.infer<typeof usageReply>;

/** `later` is the ask's "Not now" (C8). */
export const usageBody = z.object({ action: z.enum(['on', 'off', 'later', 'reset', 'forget']) });
export type UsageBody = z.infer<typeof usageBody>;

/** The page's copy, or null when its storage is empty (a new port starts empty). */
export const usageInstallBody = usageInstall.nullable();
export const usageInstallReply = z.object({
  /** The ID to keep in the page's storage. */
  install: usageInstall,
  /** The two copies differed and the older one stayed. */
  merged: z.boolean(),
});
export type UsageInstallReply = z.infer<typeof usageInstallReply>;

export const usageEventBody = z.object({
  name: z.string().max(40),
  props: z.record(z.string().max(40), z.union([z.string().max(80), z.number(), z.boolean()])),
});
export type UsageEventBody = z.infer<typeof usageEventBody>;
