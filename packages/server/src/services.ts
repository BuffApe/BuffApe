import type { Ctx } from './module.ts';

// purpose is `${serviceKey}.${fieldKey}`, set by the server.
export type ResolveSecret = (
  ref: string,
  context: Readonly<{ purpose: string; signal: AbortSignal }>,
) => Promise<string | null>;

/** Services (v0.5): the providers a module can use, declared in `services`, set in Admin › Services. */

export type ServiceChannel = 'email' | 'push' | 'sign-in' | 'inbound';

/** A service's field values by field key; secrets included, so never log or return them. */
export type ServiceFields = Readonly<Record<string, string>>;

export type ServiceTestResult = { ok: true } | { ok: false; reason: string };

export interface ServiceField {
  /** A translation key. */
  label: string;
  /** Write-only: stored encrypted, shown only as set or not. */
  secret?: true;
  optional?: true;
  /**
   * The service's `generate` makes it the first time it is turned on or tested (web push's VAPID
   * keys), so a required one never blocks either; a value already set is never replaced.
   */
  generated?: true;
  /** A choice among these values (a select); each value's label is `<label>.<value>`. */
  choices?: readonly string[];
}

/** A provider an Owner can turn on and set up, e.g. Resend for email. */
export interface ServiceDef {
  channel: ServiceChannel;
  /** A translation key: its name in Admin › Services. */
  label: string;
  fields: Readonly<Record<string, ServiceField>>;
  /**
   * Another service's key: this one turns on only while that one is on, and that one can't be
   * turned off while this one is (Sign in with Google needs Sign in with Apple).
   */
  needs?: string;
  /**
   * Sends a test to the Owner's own address or phones, or checks the credentials alone when
   * there is nowhere to send it. Its result is the service's status.
   */
  test: (ctx: Ctx, fields: ServiceFields) => Promise<ServiceTestResult>;
  /** Makes its `generated` fields (web push: its VAPID key pair); only unset ones are kept. */
  generate?: (ctx: Ctx) => Promise<ServiceFields>;
  /** A translation key: one line Admin › Services shows under its name. */
  note?: string;
  /**
   * Why these fields can't be used in this environment (a translation key), or undefined.
   * Turning on and a test answer 409 `service_refused` with it; a send fails with it.
   */
  refuse?: (fields: ServiceFields, env: Readonly<{ APE_ENV: string }>) => string | undefined;
}

/** Channels that send through one service at a time: turning on a second answers 409 `channel_taken`, naming the one on. */
export const ONE_SERVICE_CHANNELS: readonly ServiceChannel[] = ['email'];
