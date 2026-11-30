// What Admin › Services shows of a service: the shapes the views take. The list route
// (`@buffcore/contracts/services`) returns these (a secret field says only whether it is set, never
// its value).

export type ServiceChannel = 'email' | 'push' | 'sign-in' | 'inbound';

/** The channels in the order the page lists them. */
export const CHANNELS: readonly ServiceChannel[] = ['email', 'push', 'sign-in', 'inbound'];

/** The channels that send through one service at a time: `ONE_SERVICE_CHANNELS` in `@buffcore/server`. */
export const ONE_SERVICE_CHANNELS: readonly ServiceChannel[] = ['email'];

export interface ServiceFieldRow {
  key: string;
  /** A translation key. */
  label: string;
  /** Write-only: shown only as set or not, and a new value replaces it. */
  secret: boolean;
  optional: boolean;
  /** The service makes it itself when first turned on or tested (web push's keys): never asked for. */
  generated?: boolean;
  /** A choice among these values (a select), each labelled `<label>.<value>`; else free text. */
  choices?: readonly string[] | null;
  /** A plain field's value; always null for a secret. */
  value: string | null;
  /** Whether a value is stored (for a secret, all that is ever shown). */
  set: boolean;
}

export interface ServiceTest {
  at: string;
  ok: boolean;
  /** The provider's reason, when it failed. */
  reason: string | null;
}

export interface ServiceRow {
  key: string;
  channel: ServiceChannel;
  /** A translation key: its name. */
  label: string;
  on: boolean;
  fields: readonly ServiceFieldRow[];
  /** The last test since the fields last changed; null when none ran. */
  lastTest: ServiceTest | null;
  /** The service that must be on first, and stays on while this one is (Google: Apple). */
  needs?: string | null;
  /** A translation key: one line shown under its name (SMTP: it reports no deliveries). */
  note?: string | null;
  changedAt: string | null;
  changedBy: string | null;
}

/**
 * The service on in the same channel, when the channel sends through one at a time: this one can't
 * be turned on until that one is off.
 */
export function takenBy(
  row: Pick<ServiceRow, 'key' | 'channel'>,
  all: readonly ServiceRow[],
): ServiceRow | undefined {
  if (!ONE_SERVICE_CHANNELS.includes(row.channel)) return undefined;
  return all.find((s) => s.channel === row.channel && s.on && s.key !== row.key);
}

/** The status, from the last test. Untested is never passing. */
export type ServiceState = 'off' | 'untested' | 'passed' | 'failed';

export function serviceState(row: Pick<ServiceRow, 'on' | 'lastTest'>): ServiceState {
  if (!row.on) return 'off';
  if (!row.lastTest) return 'untested';
  return row.lastTest.ok ? 'passed' : 'failed';
}

/**
 * The required fields with no value stored: the service can't be turned on or tested yet. A field
 * the service makes itself isn't missing: turning on or testing makes it.
 */
export function missingFields(row: Pick<ServiceRow, 'fields'>): ServiceFieldRow[] {
  return row.fields.filter((f) => !f.optional && !f.generated && !f.set);
}
