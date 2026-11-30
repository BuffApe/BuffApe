import { z } from 'zod';
import { route } from '../route.ts';

/**
 * Kill switches (the `ops` module, ADMIN_SHELL.md): one per AI purpose, keyed by the purpose
 * (`notes.title`), and the ones modules declare in their manifest's `switches` (e.g. `exports`).
 * Off: the work stops and its fallback answers. Flipping one is an always-human, audited Owner action.
 */
export const SWITCH_KINDS = ['purpose', 'module'] as const;

/** One switch as the console lists it. */
export const SwitchRow = z.object({
  key: z.string(),
  kind: z.enum(SWITCH_KINDS),
  /** The purpose's description, or the one its module gives in `switches`. */
  description: z.string(),
  off: z.boolean(),
  /** The last change and the operator who made it; null while it never changed. */
  changedAt: z.iso.datetime().nullable(),
  changedBy: z.string().nullable(),
  /** While off, when the Owner expects it back on, if they said (the `apps` switch's "back by"). */
  backBy: z.iso.datetime().optional(),
});
export type SwitchRow = z.infer<typeof SwitchRow>;

export const listSwitches = route({
  method: 'GET',
  path: '/v1/admin/ops/switches',
  response: z.object({ items: z.array(SwitchRow) }),
  roles: ['owner'],
  name: 'list_switches',
  mcp: true,
  description:
    'Every kill switch: one per AI purpose and the ones modules declare, each with whether it is off and who last changed it. A banner shows while any is off.',
});

/** The path names the switch (`/v1/admin/ops/switches/notes.title/off`), so its audit row reads "switch notes.title". */
const switchParams = z.object({ switch: z.string().min(1).max(200) });

export const switchOff = route({
  method: 'POST',
  path: '/v1/admin/ops/switches/:switch/off',
  params: switchParams,
  /** `?backBy=`: when the Owner expects it back on, shown with maintenance mode's notice (`apps`). */
  query: z.object({ backBy: z.iso.datetime().optional() }),
  response: SwitchRow,
  roles: ['owner'],
  name: 'switch_off',
  action: { risk: 'high', alwaysHuman: true },
  mcp: true,
  description:
    'Switch this work off: an AI purpose answers with its fallback (status `killed`), a module switch stops its work. Switching `apps` off puts the apps in maintenance mode, optionally with a "back by" time. Takes effect within seconds.',
});

export const switchOn = route({
  method: 'POST',
  path: '/v1/admin/ops/switches/:switch/on',
  params: switchParams,
  response: SwitchRow,
  roles: ['owner'],
  name: 'switch_on',
  action: { risk: 'high', alwaysHuman: true },
  mcp: true,
  description:
    'Pass the switch key to re-enable an AI purpose, a module, or the apps after maintenance. Returns the updated switch; takes effect within seconds.',
});

/**
 * Maintenance mode is the kill switch `apps`. Off: member, device and profile routes answer 503
 * `maintenance` in the reader's language, with the "back by" time when the Owner gave one, and
 * live sessions can't start. The admin console (operators), sign-in and password reset
 * (`/v1/auth/*`), health, webhooks and `getMaintenance` keep working.
 */
export const MAINTENANCE_SWITCH = 'apps';

/** The error a request meets while the apps are in maintenance mode. */
export const MAINTENANCE_ERROR = {
  code: 'maintenance',
  status: 503,
  messageKey: 'ops.errors.maintenance',
} as const;

export const Maintenance = z.object({
  /** True while the `apps` switch is off. */
  maintenance: z.boolean(),
  /** When the Owner expects the apps back, if they said; the app shows it in the reader's time zone. */
  backBy: z.iso.datetime().nullable(),
});
export type Maintenance = z.infer<typeof Maintenance>;

export const getMaintenance = route({
  method: 'GET',
  path: '/v1/maintenance',
  response: Maintenance,
  access: 'public',
  name: 'get_maintenance',
  description:
    'Whether the apps are in maintenance mode, and when they should be back. Public, and answers during maintenance: the apps check it to show or clear their notice.',
  closedBecause: "The app's maintenance screen",
});

export * from './ops-jobs.ts';
export * from './ops-status.ts';
