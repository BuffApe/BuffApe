import {
  adminListDeliveries,
  getUnreadCount,
  listInAppNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@buffcore/contracts/notifications';
import { handle } from '@buffcore/server';
import { listDeliveries } from './delivery-log.ts';
import { listInApp, markAllRead, markRead, unreadCount } from './in-app.ts';

/** The in-app list (with `in-app-notifications`) and the Owner's delivery log. */
export const listRoutes = [
  handle(listInAppNotifications, ({ query }, ctx) => listInApp(ctx, query)),
  handle(getUnreadCount, (_req, ctx) => unreadCount(ctx)),
  handle(markNotificationRead, async ({ params }, ctx) => {
    await markRead(ctx, params.notificationId);
    return { ok: true as const };
  }),
  handle(markAllNotificationsRead, async (_req, ctx) => {
    await markAllRead(ctx);
    return { ok: true as const };
  }),
  handle(adminListDeliveries, ({ params, query }, ctx) =>
    listDeliveries(ctx, params.accountId, query),
  ),
];
