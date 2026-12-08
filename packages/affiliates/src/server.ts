import { onSignup } from '@buffcore/modules/identity';
import { defaultRules } from '@buffcore/modules/rules';
import { defineExtension } from '@buffcore/server';
import { entities } from './entity.ts';
import { jobs } from './ledger.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import migrations from './migrations/index.ts';
import { privacy } from './privacy.ts';
import { routes } from './routes.ts';
import { signupSeller } from './sellers.ts';
import { affiliatesSettings } from './settings.ts';

export { affiliateRedirects } from './http.ts';
export { deleteAffiliates, exportAffiliates } from './privacy.ts';
export { type AffiliatesSettings, affiliatesSettings } from './settings.ts';

export default defineExtension({
  key: 'affiliates',
  description:
    'Affiliate links, seller of record, net commission ledger and monthly manual payout review; silent by default.',
  requires: { buffcore: '>=0.8.0 <0.9.0', modules: ['payments'] },
  reads: ['contact'],
  hosts: [],
  settings: affiliatesSettings,
  entities,
  migrations,
  routes,
  jobs,
  contributes: [
    ...privacy,
    onSignup.add(signupSeller),
    ...[
      'create_affiliate',
      'close_affiliate',
      'create_link',
      'publish_terms',
      'register_client',
    ].map((name) =>
      defaultRules.add({
        action: `affiliates.${name}`,
        who: ['machines', 'agents'],
        do: 'approve',
      }),
    ),
  ],
  catalog: { en, es, ...serverLanguages },
});
