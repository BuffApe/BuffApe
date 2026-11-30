import { approveMyAsk, declineMyAsk, listMyAsks } from '@buffcore/contracts/connect';
import {
  getUnreadCount,
  listInAppNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@buffcore/contracts/notifications';
import { useAction, useRoute } from '@buffcore/sdk/react';
import type { IconName } from '@buffcore/ui';
import { useContext, useState } from 'react';
import { MeContext, useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { NotificationsView } from './NotificationsView.tsx';

/** What reading changes: the list and the bell's count. */
const READ = [listInAppNotifications.path, getUnreadCount.path];
/** What answering an ask changes: the asks, and the messages that told of them. */
const ANSWERED = [listMyAsks.path, ...READ];

/**
 * How many of the person's in-app messages are unread, for the product's bell: read every
 * minute and when the list marks any read. 0 until it is known.
 */
export function useUnreadCount(): number {
  const { api } = useShell();
  const unread = useRoute(api, getUnreadCount, {}, { refetchInterval: 60_000 });
  return unread.data?.count ?? 0;
}

export interface NotificationsScreenProps {
  /** Follow a message's link in the app (the product's router). */
  onLink: (link: string) => void;
  onSettings: () => void;
  onBack: () => void;
  /** Each kind's icon, by the kind's key; a bell otherwise. */
  icons?: Readonly<Record<string, IconName>>;
  /** With `user-door` on: the calls the member's AI clients and keys asked first, to answer here. */
  asks?: boolean;
}

/**
 * The in-app list, wired: opening a message marks it read and follows its link; with `asks`, what
 * the member's AI clients and keys asked first comes above it, approved or declined in place.
 */
export function NotificationsScreen(props: NotificationsScreenProps) {
  const { onLink, onSettings, onBack, icons = {}, asks = false } = props;
  const { api } = useShell();
  const me = useContext(MeContext);
  const list = useRoute(api, listInAppNotifications, { query: { limit: 50 } });
  const waiting = useRoute(api, listMyAsks, {}, { enabled: asks && Boolean(me), retry: false });
  const markRead = useAction(api, markNotificationRead, READ);
  const readAll = useAction(api, markAllNotificationsRead, READ);
  const approve = useAction(api, approveMyAsk, ANSWERED);
  const decline = useAction(api, declineMyAsk, ANSWERED);
  const [answering, setAnswering] = useState<{ id: string; failed?: boolean }>();

  if (list.error) return <Offline onRetry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  const items = list.data.items;
  const names = new Map((me?.accounts ?? []).map((a) => [a.id, a.displayId]));
  const answer = (which: 'approve' | 'decline', id: string) => {
    setAnswering({ id });
    const done = {
      onSuccess: () => setAnswering(undefined),
      onError: () => setAnswering({ id, failed: true }),
    };
    if (which === 'approve') approve.mutate({ params: { itemId: id } }, done);
    else decline.mutate({ params: { itemId: id } }, done);
  };
  const busy = approve.isPending ? 'approve' : decline.isPending ? 'decline' : undefined;
  return (
    <NotificationsView
      items={items.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        at: Date.parse(n.at),
        read: n.readAt !== null,
        ...(icons[n.kind] ? { icon: icons[n.kind] } : {}),
      }))}
      onOpen={(id) => {
        const item = items.find((n) => n.id === id);
        if (item?.readAt === null) markRead.mutate({ params: { notificationId: id } });
        if (item?.link) onLink(item.link);
      }}
      onReadAll={() => readAll.mutate({})}
      onSettings={onSettings}
      onBack={onBack}
      asks={(waiting.data?.items ?? []).map((a) => ({
        id: a.id,
        by: a.by,
        action: a.title,
        account: names.get(a.accountId ?? '') ?? '',
        at: a.createdAt,
      }))}
      onApprove={(id) => answer('approve', id)}
      onDecline={(id) => answer('decline', id)}
      {...(answering ? { answering: { ...answering, ...(busy ? { busy } : {}) } } : {})}
    />
  );
}
