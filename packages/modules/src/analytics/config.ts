import { type App, settingsOf } from '@buffcore/server';
import { z } from 'zod';

/**
 * What a product sets about analytics, in its composition's settings:
 * `defineApp({ …, settings: { analytics: { activity } } })`, checked at start.
 */
export const analyticsSettingsSchema = z.object({
  /** The events that make a person active on a day. Default `['app_opened']`. */
  activity: z.array(z.string().min(1)).min(1).default(['app_opened']),
});

/** What a product may set (every field optional). */
export type AnalyticsConfig = z.input<typeof analyticsSettingsSchema>;
export type AnalyticsSettings = z.output<typeof analyticsSettingsSchema>;

/** The activity events in force; throws when the `analytics` feature is off. */
export const analyticsSettings = (app: Pick<App, 'composition'>): AnalyticsSettings =>
  settingsOf<AnalyticsSettings>(app, 'analytics');
