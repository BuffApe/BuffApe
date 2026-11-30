import { z } from 'zod';
import { route } from '../route.ts';

/**
 * Operations › Status (`ops`): each process, the database, Redis, AI providers, email and push.
 * Honest by rule: what nothing tells us is `unknown`, never `healthy`. Re-exported from
 * `@buffcore/contracts/ops`.
 *
 * - A process is `healthy` while its heartbeat (every 15 s) is under 45 s old, `down` after that
 *   or once it stopped, `unknown` when it never beat.
 * - The database and Redis are `healthy` when they answer, else `down`.
 * - An AI provider, email and push read the last `windowMinutes`: no calls or messages is
 *   `unknown`, 20% failed or more is `degraded`, all failed is `down`. A channel with no service
 *   on is `off`; with none sent, a failed last test is `down`.
 * - The last backup and restore test (`ops_backups`): see `BackupStatus`.
 * - A module's or an extension's own lines (`statusChecks` in `@buffcore/modules/ops`): see
 *   `ModuleStatus`.
 */
export const STATUS_STATES = ['healthy', 'degraded', 'down', 'unknown', 'off'] as const;
export type StatusState = (typeof STATUS_STATES)[number];

/** The share of failures that makes a provider or a channel `degraded`. */
export const DEGRADED_AT = 0.2;
/** How far back AI calls and messages count. */
export const STATUS_WINDOW_MINUTES = 15;

export const ProcessStatus = z.object({
  /** `api`, `worker`, or a name from the product's `processes`. */
  name: z.string(),
  state: z.enum(['healthy', 'down', 'unknown']),
  /** Its last heartbeat; null when never seen. */
  lastSeenAt: z.iso.datetime().nullable(),
  /** The release it was running at its last heartbeat. */
  release: z.string().nullable(),
});
export type ProcessStatus = z.infer<typeof ProcessStatus>;

export const StoreStatus = z.object({
  key: z.enum(['database', 'redis']),
  state: z.enum(['healthy', 'down']),
});
export type StoreStatus = z.infer<typeof StoreStatus>;

export const ProviderStatus = z.object({
  /** As profiles name it, e.g. `anthropic`. */
  provider: z.string(),
  state: z.enum(['healthy', 'degraded', 'down', 'unknown']),
  /** Attempts that reached the provider in the window, and those that failed (an error or a timeout). */
  calls: z.number().int(),
  failed: z.number().int(),
  lastCallAt: z.iso.datetime().nullable(),
});
export type ProviderStatus = z.infer<typeof ProviderStatus>;

export const ChannelStatus = z.object({
  channel: z.enum(['email', 'push']),
  state: z.enum(STATUS_STATES),
  /** The channel's services that are on (Admin › Services), e.g. `resend`. */
  services: z.array(z.string()),
  /** Messages sent or failed in the window (not those waiting), and those that failed. */
  messages: z.number().int(),
  failed: z.number().int(),
  /** The newest test among the services that are on. */
  lastTest: z.object({ at: z.iso.datetime(), ok: z.boolean() }).nullable(),
});
export type ChannelStatus = z.infer<typeof ChannelStatus>;

/** `backup` is a run of `ape backup`; `restore_test` one of `ape backup test`. */
export const BACKUP_KINDS = ['backup', 'restore_test'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

/**
 * Why a backup or a restore test failed: the key is missing, malformed or the field-encryption
 * key (`bad_key`), or doesn't open the backup (`wrong_key`); `pg_dump` failed (`dump_failed`);
 * the bucket refused the upload or the download (`upload_failed`, `download_failed`); there is no
 * backup to test (`no_backup`) or its object is gone (`missing_backup`); `pg_restore` failed
 * (`restore_failed`); the restored row counts differ from those taken at backup
 * (`counts_differ`); anything else (`failed`). Never a tool's own message: it can quote a row.
 */
export const BACKUP_FAILURES = [
  'bad_key',
  'wrong_key',
  'dump_failed',
  'upload_failed',
  'no_backup',
  'missing_backup',
  'download_failed',
  'restore_failed',
  'counts_differ',
  'failed',
] as const;
export type BackupFailure = (typeof BACKUP_FAILURES)[number];

/**
 * A backup or a restore test is late once the last that worked is older than this, in hours:
 * production's cron backs up nightly and tests weekly, so a missed night or week shows.
 */
export const BACKUP_LATE_HOURS: Record<BackupKind, number> = { backup: 48, restore_test: 8 * 24 };

export const BackupStatus = z.object({
  kind: z.enum(BACKUP_KINDS),
  /**
   * `unknown` when none ever ran, `down` when the last one failed, `degraded` when the last one
   * worked but is late (`BACKUP_LATE_HOURS`), else `healthy`.
   */
  state: z.enum(['healthy', 'degraded', 'down', 'unknown']),
  /** When the last one ended; null when none ever ran. */
  lastRunAt: z.iso.datetime().nullable(),
  /** When the last one that worked ended; null when none has. */
  lastOkAt: z.iso.datetime().nullable(),
  /** Why the last one failed; null when it worked or none ran. */
  reason: z.enum(BACKUP_FAILURES).nullable(),
});
export type BackupStatus = z.infer<typeof BackupStatus>;

/**
 * What a module's or an extension's check answers: its state, the one value that matters in the
 * reader's language ("42 waiting"), and when it last heard from what it watches (null: never).
 */
export const CheckResult = z.object({
  state: z.enum(STATUS_STATES),
  value: z.string().optional(),
  lastSeenAt: z.iso.datetime().nullable().optional(),
});
export type CheckResult = z.infer<typeof CheckResult>;

/** One thing a check watches among several that come and go at run time (a machine, a device). */
export const CheckItem = CheckResult.extend({
  /** Unique within its check, and never `more` (reserved); its line's key is `<check key>.<item key>`. */
  key: z.string().min(1).max(100),
  /** Shown as given: data, such as a machine's name, not a catalog key. */
  name: z.string().min(1).max(200),
  /** A console path that explains it; else the check's own. */
  screen: z.string().optional(),
});
export type CheckItem = z.infer<typeof CheckItem>;
/** At most this many items show under one check; the rest become one "and N more" line. */
export const ITEMS_SHOWN = 50;

/** A line a check adds: its key (`payments.events`), its name, and the console screen that explains it. */
export const ModuleLine = CheckResult.extend({
  key: z.string(),
  name: z.string(),
  /** A console path, e.g. `/ext/payments`. */
  screen: z.string().optional(),
});
export type ModuleLine = z.infer<typeof ModuleLine>;

/**
 * A module's lines, under its name. A check that throws, answers out of shape or takes over 2
 * seconds is `unknown`. Modules and their lines come worst first: down, degraded, unknown,
 * healthy, off (`WORST_FIRST`).
 */
export const ModuleStatus = z.object({
  /** The module's key. */
  key: z.string(),
  /** Its name in the reader's language (its string `<key>.name`), else its key. */
  name: z.string(),
  lines: z.array(ModuleLine),
});
export type ModuleStatus = z.infer<typeof ModuleStatus>;

/** States by what needs looking at first. */
export const WORST_FIRST: readonly StatusState[] = [
  'down',
  'degraded',
  'unknown',
  'healthy',
  'off',
];

export const OpsStatus = z.object({
  checkedAt: z.iso.datetime(),
  windowMinutes: z.number().int(),
  processes: z.array(ProcessStatus),
  stores: z.array(StoreStatus),
  /** Empty when `ai` is off. */
  ai: z.array(ProviderStatus),
  /** A line per channel some service is declared for. */
  channels: z.array(ChannelStatus),
  /** The last backup and the last restore test, in that order. */
  backups: z.array(BackupStatus),
  /** The lines modules and extensions add, by module. */
  modules: z.array(ModuleStatus),
});
export type OpsStatus = z.infer<typeof OpsStatus>;

export const getStatus = route({
  method: 'GET',
  path: '/v1/admin/ops/status',
  response: OpsStatus,
  roles: ['owner'],
  name: 'get_status',
  mcp: true,
  description:
    'Service status: each process (healthy, down when its heartbeat stopped, unknown when never seen), the database and Redis, each AI provider and email and push over the last 15 minutes (unknown with nothing sent, degraded at 20% failed, down when all failed), the last backup and restore test (unknown when none ran, down when the last failed, degraded when late), and the lines modules and extensions add, by module, worst first (unknown when a check fails or takes over 2 seconds).',
});
