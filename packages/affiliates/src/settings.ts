import { type App, settingsOf } from '@buffcore/server';
import { z } from 'zod';

/** Only a path on the product's app, including no protocol-relative or backslash targets. */
export const localPath = z
  .string()
  .max(2048)
  .refine(
    (path) =>
      path.startsWith('/') &&
      !path.startsWith('//') &&
      !/[\\\s]/.test(path) &&
      [...path].every((character) => character.charCodeAt(0) >= 32),
  );
export const affiliatesSettings = z.object({
  silent: z.boolean().default(true),
  rates: z
    .record(z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/), z.number().int().min(0).max(10_000))
    .default({}),
  durationMonths: z.number().int().min(1).max(120).default(12),
  landingPath: localPath.default('/'),
});
export type AffiliatesSettings = z.infer<typeof affiliatesSettings>;
export const settings = (app: App) => settingsOf<AffiliatesSettings>(app, 'affiliates');
