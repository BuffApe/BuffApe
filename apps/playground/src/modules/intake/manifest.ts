import { discoveryChannels } from '@buffcore/modules/connect';
import { notificationKinds } from '@buffcore/modules/notifications';
import { defaultRules } from '@buffcore/modules/rules';
import { defineModule } from '@buffcore/server';
import { IntakeAnswer } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.ts';
import migrations from './migrations/index.ts';
import { privacy } from './privacy.ts';
import { routes } from './routes.ts';
import { minimal } from './seeds.ts';
import { CAMPAIGN, campaign } from './send.ts';

export default defineModule({
  key: 'intake',
  description: 'The playground intake form and its operator-approved email campaign example.',
  scope: 'app',
  requires: {
    modules: ['identity', 'content', 'consent', 'connect', 'notifications', 'rules', 'privacy'],
  },
  entities: [IntakeAnswer],
  migrations,
  routes,
  seeds: { minimal },
  catalog: { en, es },
  contributes: [
    discoveryChannels.add({ email: { module: 'notifications', consent: 'intake_email' } }),
    notificationKinds.add({ [CAMPAIGN]: campaign }),
    defaultRules.add({
      action: 'intake.email_members',
      who: ['machines', 'agents'],
      do: 'approve',
      edit: false,
    }),
    ...privacy,
  ],
});
