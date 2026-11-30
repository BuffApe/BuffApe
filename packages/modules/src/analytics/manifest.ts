import { getAnalyticsCounts } from '@buffcore/contracts/analytics';
import { defineModule, handle, type ModuleManifest } from '@buffcore/server';
import { analyticsSettingsSchema } from './config.ts';
import { analyticsCounts } from './counts.ts';

/**
 * The `analytics` feature (EVENTS_ANALYTICS.md): a few fixed dashboards over existing tables. Its
 * settings (the activity events) are the composition's `settings.analytics`.
 */
export function analyticsModule(): ModuleManifest {
  return defineModule({
    key: 'analytics',
    description:
      "Analytics: active people per day, week and month from the product's activity events, live sessions and their minutes when realtime is on, and usage by language. Owner-only reads over existing tables.",
    settings: analyticsSettingsSchema,
    routes: [handle(getAnalyticsCounts, async (_req, ctx) => analyticsCounts(ctx))],
  });
}

export default analyticsModule();
