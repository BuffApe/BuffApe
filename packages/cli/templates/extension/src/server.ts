import { defaultRules } from '@buffcore/modules/rules';
import { defineExtension } from '@buffcore/server';
import { ItemEntity } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { privacy } from './privacy.ts';
import { routes } from './routes.ts';

export default defineExtension({
  key: '{{key}}',
  description: '{{name}} items, composed in any product with its own grant.',
  requires: { buffcore: '{{buffcore}}' },
  reads: ['content'],
  hosts: [],
  entities: [ItemEntity],
  migrations,
  routes,
  events: { '{{key}}.created': { subject: '{{key}}' } },
  contributes: [
    defaultRules.add({ action: '{{key}}.create_item', who: ['machines', 'agents'], do: 'run' }),
    ...privacy,
  ],
  catalog: { en, es },
});
