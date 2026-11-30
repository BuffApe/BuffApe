import { defineModule } from '@buffcore/server';
import { Event } from './entities.ts';
import migrations from './migrations/index.ts';
import { eventsPrivacy } from './privacy.ts';
import { routes } from './routes.ts';

export default defineModule({
  key: 'events',
  description:
    'First-party usage events, each about a subject: typed names and props (IDs, enums, numbers, booleans; never free text), batch-inserted into one table, with one job queued for each subscriber (a job with `on`) in the same transaction.',
  entities: [Event],
  migrations,
  routes,
  events: { app_opened: {} },
  contributes: eventsPrivacy,
});
