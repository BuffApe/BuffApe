import { defaultRules } from '@buffcore/modules/rules';
import { defineExtension } from '@buffcore/server';
import { FeedbackEntity } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import migrations from './migrations/index.ts';
import { feedbackPrivacy } from './privacy.ts';
import { routes } from './routes.ts';

export { deleteFeedback, exportFeedback } from './privacy.ts';

/**
 * The feedback extension (the extension guide in EXTENSIONS.md): a record type, an action, an
 * event, a default rule, an admin section (`./admin`) and an app screen (`./app`). Its key starts
 * all it names; what it reads is the members' own words, so a product grants it `content`.
 */
export default defineExtension({
  key: 'feedback',
  description:
    'Members send feedback from the app; the Owner reads it and closes it in the console. A machine or an agent may close feedback without asking.',
  requires: { buffcore: '>=0.8.0 <0.9.0' },
  reads: ['content'],
  hosts: [],
  entities: [FeedbackEntity],
  migrations,
  routes,
  events: { 'feedback.sent': { subject: 'feedback' } },
  contributes: [
    // Closing feedback is low risk: a machine or an agent closes it without waiting for a person.
    defaultRules.add({ action: 'feedback.close_item', who: ['machines', 'agents'], do: 'run' }),
    ...feedbackPrivacy,
  ],
  catalog: { en, es, ...serverLanguages },
});
