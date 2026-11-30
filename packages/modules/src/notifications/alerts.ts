import {
  getOperatorAlerts,
  type OperatorAlerts,
  setOperatorAlerts,
} from '@buffcore/contracts/notifications';
import { getStatus } from '@buffcore/contracts/ops';
import type { InferEntity } from '@buffcore/db';
import { incidentDigest, incidentNotice, incidentPush } from '@buffcore/emails';
import { matchLocale } from '@buffcore/i18n';
import { type Ctx, forbidden, handle, type NotificationKindDef } from '@buffcore/server';
import { activeOperators, findPeople, OWNER } from '../identity/index.ts';
import { NotificationSettings } from './entities.ts';

/**
 * Operator alerts (BR4): who hears about incidents, and how. The operators who can see Status
 * (its route's roles: Owners today) each choose for themselves in the operator menu: urgent
 * alerts (email and push at once, on until turned off) and the daily digest (one email, off
 * until turned on), kept on their notification settings. Neither kind can be turned off in the
 * general settings: these two switches are the one place.
 */

/** The urgent notice and its recovery notice: past quiet hours, to the pages' devices too. */
export const ALERT = 'notifications.incident';
/** The daily digest. */
export const DIGEST = 'notifications.digest';

/** The digest's time zone for an operator who has none (no quiet hours): the product sets none. */
export const TIME_ZONE = 'UTC';

export const alertKinds: Record<string, NotificationKindDef> = {
  [ALERT]: {
    description:
      'An incident, at once and once more when it recovers, to operators with urgent alerts on.',
    to: ['operator'],
    channels: ['email', 'push'],
    optional: false,
    urgent: true,
    email: incidentNotice,
    text: incidentPush,
  },
  [DIGEST]: {
    description: 'The day’s incidents, once a day, to operators with the daily digest on.',
    to: ['operator'],
    channels: ['email'],
    optional: false,
    email: incidentDigest,
  },
};

type Row = InferEntity<typeof NotificationSettings>;

/** A row's switches; no row (or a column not read back yet) is the defaults. */
const switchesOf = (row: Row | null | undefined): OperatorAlerts => ({
  urgent: row?.urgentAlerts ?? true,
  digest: row?.alertDigest ?? false,
});

/** An operator who can see Status: their switches, language and time zone. */
export interface Listener extends OperatorAlerts {
  userId: string;
  locale: string;
  timeZone: string;
}

/** Every active operator who can see Status. */
export async function listeners(ctx: Ctx): Promise<Listener[]> {
  const ids = new Set<string>();
  // An Owner may open every admin route.
  for (const role of new Set([OWNER, ...getStatus.roles])) {
    for (const o of await activeOperators(ctx.em, { role })) ids.add(o.userId);
  }
  const people = await findPeople(ctx.em, [...ids]);
  const rows = await ctx.em.find(NotificationSettings, { userId: { $in: [...ids] } });
  const byId = new Map(rows.map((r) => [r.userId, r]));
  return people.map((p) => {
    const row = byId.get(p.id);
    return {
      userId: p.id,
      locale: matchLocale(p.locale ? [p.locale] : [], ctx.app.product.locales),
      timeZone: row?.quietHours?.timeZone ?? TIME_ZONE,
      ...switchesOf(row),
    };
  });
}

/** The signed-in operator: the routes' roles let only those who can see Status through. */
function operatorId(ctx: Ctx): string {
  if (ctx.actor?.kind !== 'operator') throw forbidden();
  return ctx.actor.id;
}

/** Turn one switch or both; a new row keeps everything else at its default. */
async function setAlerts(ctx: Ctx, input: Partial<OperatorAlerts>): Promise<OperatorAlerts> {
  const userId = operatorId(ctx);
  const row =
    (await ctx.em.findOne(NotificationSettings, { userId })) ??
    ctx.em.create(NotificationSettings, {
      userId,
      off: {},
      quietHours: null,
      updatedAt: new Date(),
    });
  const now = switchesOf(row);
  const next = { urgent: input.urgent ?? now.urgent, digest: input.digest ?? now.digest };
  row.urgentAlerts = next.urgent;
  row.alertDigest = next.digest;
  row.updatedAt = new Date();
  await ctx.em.flush();
  return next;
}

export const alertRoutes = [
  handle(getOperatorAlerts, async (_req, ctx) =>
    switchesOf(await ctx.em.findOne(NotificationSettings, { userId: operatorId(ctx) })),
  ),
  handle(setOperatorAlerts, async ({ body }, ctx) => setAlerts(ctx, body)),
];
