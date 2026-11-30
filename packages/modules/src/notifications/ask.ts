import { actionTitle, type NotificationKindDef } from '@buffcore/server';

/**
 * A call a member's own AI client or key asked first (the user door, CONNECT.md), waiting for
 * them: the in-app message that says so. They answer it in the app's notifications; `connect`
 * sends it when the call is held.
 */
export const ASK = 'notifications.ask';

export const askKind: Record<string, NotificationKindDef> = {
  [ASK]: {
    description:
      "A call the member's own AI client or key asked first, waiting for them to approve or decline it in the app.",
    to: ['member'],
    channels: ['in-app'],
    // The only way they hear of it, so it can't be turned off.
    optional: false,
    text: (data: { by: string; action: string }, t) => ({
      title: t('notifications.ask.title', { by: data.by }),
      body: t('notifications.ask.body', { by: data.by, action: actionTitle(t, data.action) }),
    }),
  },
};
