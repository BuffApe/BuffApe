import type { ProductConfig } from '@buffcore/config';
import type { InboxConfig } from '@buffcore/modules/inbox';

/**
 * The playground's "Report a problem": two categories land in Support, where a reply is drafted;
 * "Something felt wrong" is a medium flag in Safety, left to a person (the support playbook says
 * so), while the `safety` feature is on (in Support otherwise). Each is named in the app's and
 * the admin's catalogs, in English and Spanish. A high flag (a note with the test phrase) pages
 * every Owner: BuffCore's default `pageAt`.
 */
export const inboxFor = (product: ProductConfig): InboxConfig => ({
  reports: {
    problem: { as: 'report' },
    question: { as: 'report' },
    felt_wrong: product.features.includes('safety')
      ? { as: 'flag', severity: 'medium' }
      : { as: 'report' },
  },
});
