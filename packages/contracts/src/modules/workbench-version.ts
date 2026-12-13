import { z } from 'zod';

/**
 * The studio's version notice (C3): `GET /api/version` answers what this product is behind by,
 * from the version check's cache (the server refreshes it at most once a day, never while a page
 * waits). `POST /api/version` takes one of the person's choices and answers the same shape.
 */
export const versionLineSchema = z.object({
  kind: z.enum(['new', 'better', 'fixed', 'security']),
  text: z.string().max(400),
});

/** A newer release, as the chip and the What's new sheet show it. */
export const versionNewsSchema = z.object({
  /** The public name, from the package's `displayName`. */
  product: z.string().max(100),
  current: z.string().max(60),
  latest: z.string().max(60),
  /** Releases since the person's, as far as the highlights list them. */
  behind: z.number().int().min(0),
  security: z.boolean(),
  /** Every highlight since `current`, newest first. */
  lines: z.array(versionLineSchema).max(200),
  /** The features whose upgrade notes need steps (`every` when they are for every product). */
  stepsFor: z.array(z.string().max(60)).max(40),
  /** Skipped, or a security release put off and its week not over: no chip, no banner. */
  skipped: z.boolean(),
  changelogUrl: z
    .string()
    .max(2048)
    .regex(/^https:\/\/github\.com\//)
    .nullable(),
});

/** After an upgrade: what is new since the version the studio last ran, once. */
export const versionNowSchema = z.object({
  product: z.string().max(100),
  current: z.string().max(60),
  lines: z.array(versionLineSchema).max(200),
});

export const versionAnswerSchema = z.object({
  news: versionNewsSchema.nullable(),
  now: versionNowSchema.nullable(),
  /** The Settings switch: `locked` when `APE_UPDATE_CHECK=0` turns it off. */
  check: z.enum(['on', 'off', 'locked']),
});

export const versionBodySchema = z.discriminatedUnion('action', [
  /** Skip (or, for a security release, put off for a week) this version. */
  z.object({ action: z.literal('skip'), version: z.string().max(60) }),
  /** "Now in your studio" was seen. */
  z.object({ action: z.literal('seen') }),
  z.object({ action: z.literal('check'), on: z.boolean() }),
]);

export type VersionLine = z.infer<typeof versionLineSchema>;
export type VersionNews = z.infer<typeof versionNewsSchema>;
export type VersionNow = z.infer<typeof versionNowSchema>;
export type VersionAnswer = z.infer<typeof versionAnswerSchema>;
export type VersionBody = z.infer<typeof versionBodySchema>;
