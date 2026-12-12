import { onDeleteAccount, onExportAccount } from '@buffcore/modules/privacy';
import type { Contribution } from '@buffcore/server';

/**
 * Publish's part of privacy requests: nothing to export or delete. The records' rows (paths,
 * redirects, schedules, revisions) hold item IDs and times; who wrote and published a record is
 * content's. A request to publish names who asked, but requests are staff work, like inbox's and
 * content's rows: staff are left out of deletion and keep their names, and nothing is exported.
 */
export const recordsPrivacy: Contribution[] = [
  onExportAccount.add(async () => ({})),
  onDeleteAccount.add(async () => ({})),
];
