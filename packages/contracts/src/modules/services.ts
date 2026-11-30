import { z } from 'zod';
import { route } from '../route.ts';

export type SecretReference = Readonly<{ ref: string }>;
export type ServiceSetting = string | SecretReference;

export const serviceSetting = z.union([
  z.string().trim().max(10_000),
  z.strictObject({
    ref: z
      .string()
      .max(1_000)
      .refine((key) => key.trim().length > 0 && !/[\p{Cc}\u2028\u2029]/u.test(key)),
  }),
]);

/**
 * Services (core, in `ops`; Admin › Services): the providers modules register in their manifest's
 * `services` (e.g. Resend for email, Apple and Google for sign-in), which the Owner sets up, tests and turns on. Secret fields
 * are write-only: they show only as set or not, never their value. Owner only, every change is
 * audited without values, and none is offered to machines (each write is `alwaysHuman`).
 */
export const SERVICE_CHANNELS = ['email', 'push', 'sign-in', 'inbound'] as const;

/** One field of a service. A secret's value never leaves the server: only `set` says it has one. */
export const ServiceFieldRow = z.object({
  key: z.string(),
  /** A translation key (`admin.services.fields.<service>.<field>`). */
  label: z.string(),
  secret: z.boolean(),
  optional: z.boolean(),
  /** The service makes it itself when first turned on or tested (web push's keys): never asked for. */
  generated: z.boolean(),
  /** A choice among these values (a select), each labelled `<label>.<value>`; absent or null when free text. */
  choices: z.array(z.string()).nullish(),
  /** A plain field's value; always null for a secret. */
  value: z.string().nullable(),
  set: z.boolean(),
  external: z.boolean().optional(),
});
export type ServiceFieldRow = z.infer<typeof ServiceFieldRow>;

/** The last test since the fields last changed: when, and the provider's reason when it failed. */
export const ServiceTest = z.object({
  at: z.iso.datetime(),
  ok: z.boolean(),
  reason: z.string().nullable(),
});
export type ServiceTest = z.infer<typeof ServiceTest>;

/**
 * One service as Admin › Services lists it. Its honest status comes from `on` and `lastTest`: off;
 * on, not tested yet (no test since the fields last changed); on, test passed or failed. Untested
 * is never shown as passing.
 */
export const ServiceRow = z.object({
  key: z.string(),
  channel: z.enum(SERVICE_CHANNELS),
  /** A translation key: its name (`admin.services.names.<service>`). */
  label: z.string(),
  on: z.boolean(),
  /** Kept while it is off too, so a test made before turning it on still shows. */
  lastTest: ServiceTest.nullable(),
  fields: z.array(ServiceFieldRow),
  /** The service that must be on before this one turns on, and stays on while it is (Google: Apple). */
  needs: z.string().nullable(),
  /** A translation key: one line shown under its name (SMTP: it reports no deliveries), or null. */
  note: z.string().nullish(),
  /** The last change to its fields or its on/off, and the operator who made it; null if never set. */
  changedAt: z.iso.datetime().nullable(),
  changedBy: z.string().nullable(),
});
export type ServiceRow = z.infer<typeof ServiceRow>;

/**
 * What a channel's messages do while none of its services is on: tests keep them (the outbox,
 * fake push in memory), development writes them to files (`.ape/emails`, `.ape/push`), and
 * production logs each one failed.
 */
export const NONE_ON = ['kept', 'files', 'failed'] as const;

export const listServices = route({
  method: 'GET',
  path: '/v1/admin/services',
  response: z.object({ items: z.array(ServiceRow), noneOn: z.enum(NONE_ON) }),
  roles: ['owner'],
  name: 'list_services',
  description:
    'The services the modules that are on can use, by channel, each with its status, last test and fields (a secret only as set or not), and what messages do on a channel with none on.',
  closedBecause: "An operator's console action",
});

/** The path names the service (`/v1/admin/services/resend/on`), so its audit row reads "service resend". */
const serviceParams = z.object({ service: z.string().min(1).max(100) });

export const setServiceFields = route({
  method: 'PATCH',
  path: '/v1/admin/services/:service',
  params: serviceParams,
  body: z.object({
    /** By field key; a field left out stays as it is, and an empty value clears it. */
    fields: z.record(z.string().min(1).max(100), serviceSetting),
  }),
  response: ServiceRow,
  roles: ['owner'],
  name: 'set_service_fields',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Set a service's fields. A new secret replaces the old one, which is never shown. Changing a field makes the service untested again; a service that is on keeps every field it needs.",
  closedBecause: "An operator's console action",
});

export const turnServiceOn = route({
  method: 'POST',
  path: '/v1/admin/services/:service/on',
  params: serviceParams,
  response: ServiceRow,
  roles: ['owner'],
  name: 'turn_service_on',
  action: { risk: 'high', alwaysHuman: true },
  description:
    'Turn a service on, once every field it needs is set and the service takes its settings here (a service that makes its own fields, such as keys, makes them now if it has not yet). Its channel sends through it within seconds. Email sends through one service at a time: while another is on, this is refused (channel_taken).',
  closedBecause: "An operator's console action",
});

export const turnServiceOff = route({
  method: 'POST',
  path: '/v1/admin/services/:service/off',
  params: serviceParams,
  response: ServiceRow,
  roles: ['owner'],
  name: 'turn_service_off',
  action: { risk: 'high', alwaysHuman: true },
  description:
    'Turn a service off; its fields are kept. Within seconds its channel stops sending through it.',
  closedBecause: "An operator's console action",
});

export const testService = route({
  method: 'POST',
  path: '/v1/admin/services/:service/test',
  params: serviceParams,
  response: ServiceRow,
  roles: ['owner'],
  name: 'test_service',
  action: { risk: 'low', alwaysHuman: true },
  description:
    "Test a service with its saved fields, on or off: it sends to the Owner's own address or devices, or checks the credentials alone. The result, with the provider's reason when it fails, becomes its status.",
  closedBecause: "An operator's console action",
});
