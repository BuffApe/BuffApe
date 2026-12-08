import { defaultRules } from '@buffcore/modules/rules';
import { defineExtension } from '@buffcore/server';
import { adminRoutes } from './admin-routes.ts';
import { EntryEntity } from './entity.ts';
import { jobs } from './jobs.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { serverLanguages } from './locales/lang/index.ts';
import migrations from './migrations/index.ts';
import { waitlistPrivacy } from './privacy.ts';
import { publicRoutes } from './routes.ts';

export { isInvited } from './invited.ts';
export { deleteWaitlist, exportWaitlist } from './privacy.ts';

/**
 * The waitlist extension (its guide is the package's README): a public launch page where people
 * join by email, each with a referral link that moves them up, and invitations sent in batches
 * from the console. What it holds is email addresses, so a product grants it `contact`.
 */
export default defineExtension({
  key: 'waitlist',
  description:
    'A launch page where people join a waitlist by email, each with a referral link that moves them up; the Owner invites the next people in batches.',
  requires: { buffcore: '>=0.8.0 <0.9.0' },
  reads: ['contact'],
  hosts: [],
  entities: [EntryEntity],
  migrations,
  routes: [...publicRoutes, ...adminRoutes],
  jobs,
  events: {
    'waitlist.joined': { subject: 'waitlist_entry', props: { referred: 'boolean' } },
    'waitlist.invited': { subject: 'waitlist_entry' },
  },
  contributes: [
    // Inviting is always a person's call: a machine or an agent may propose a batch, which waits
    // for the Owner to approve it as it is.
    defaultRules.add({
      action: 'waitlist.invite_next',
      who: ['machines', 'agents'],
      do: 'approve',
    }),
    ...waitlistPrivacy,
  ],
  catalog: { en, es, ...serverLanguages },
});
