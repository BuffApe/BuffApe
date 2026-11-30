import { BACKUP_FAILURES, BACKUP_KINDS } from '@buffcore/contracts/ops';
import { defineEntity, EncryptedText, p, primaryId } from '@buffcore/db';

/**
 * A kill switch someone has changed, by key (a purpose's key, or one a module declares). A switch
 * with no row is on. The audit log keeps the history; this keeps the current state.
 */
export const OpsSwitch = defineEntity({
  name: 'OpsSwitch',
  tableName: 'ops_switches',
  properties: {
    key: p.text().primary(),
    off: p.boolean(),
    changedAt: p.datetime(),
    changedBy: p.text(),
    /** While off, when the Owner expects it back on: the `apps` switch's "back by" (maintenance). */
    backBy: p.datetime().nullable(),
  },
});

/**
 * A service the Owner has set, by its key (e.g. `resend`). A service with no row is off. Secret
 * fields are kept together as one JSON value, encrypted with APE_ENCRYPTION_KEY; they leave this
 * table only for the service's own code (`serviceConfig`, its `test`). The last test is cleared
 * when a field changes, so a result always belongs to the fields it tested.
 */
export const OpsService = defineEntity({
  name: 'OpsService',
  tableName: 'ops_services',
  properties: {
    key: p.text().primary(),
    enabled: p.boolean(),
    /** Plain fields by key. */
    fields: p.json<Record<string, string>>(),
    /** Secret fields by key, as JSON, encrypted; null when none is set. */
    secrets: p.type(EncryptedText).nullable(),
    testedAt: p.datetime().nullable(),
    testOk: p.boolean().nullable(),
    /** The provider's reason when the last test failed. */
    testReason: p.text().nullable(),
    changedAt: p.datetime(),
    changedBy: p.text(),
  },
});

/**
 * Status's two kinds of run (`BACKUP_KINDS`). `restore` stays allowed for the rows the first
 * restores wrote; a restore writes none now (`restore.ts`).
 */
export const BACKUP_RUN_KINDS = [...BACKUP_KINDS, 'restore'] as const;

/**
 * One run of `ape backup` (`backup`) or `ape backup test` (`restore_test`), written when it ends
 * (`backups.ts`, `restore.ts`), for Status. A backup names its object in storage, its size and the
 * row count of each table, taken in the dump's own snapshot (and sealed in the backup itself:
 * listing and restoring never read these rows); a restore test names the backup it restored and
 * the counts it found. A failed run says why, as a code. Never the key. Rows older than 30 days
 * are removed after each backup.
 */
export const OpsBackup = defineEntity({
  name: 'OpsBackup',
  tableName: 'ops_backups',
  properties: {
    id: primaryId(),
    kind: p.enum(BACKUP_RUN_KINDS),
    at: p.datetime(),
    ok: p.boolean(),
    reason: p.enum(BACKUP_FAILURES).nullable(),
    objectKey: p.text().nullable(),
    bytes: p.bigint('number').nullable(),
    /** Rows per table (`<schema>.<table>`). */
    counts: p.json<Record<string, number>>().nullable(),
  },
});
