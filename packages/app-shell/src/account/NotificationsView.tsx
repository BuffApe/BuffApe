import { useLocale, useT } from '@buffcore/i18n/react';
import { Button, IconButton, type NotificationItem, NotificationList } from '@buffcore/ui';
import { type Answering, type AskItem, AsksList } from './AsksList.tsx';
import { AccountFrame } from './parts.tsx';

export interface NotificationsViewProps {
  /** The caller's in-app messages, newest first (`GET /v1/notifications`). */
  items: readonly NotificationItem[];
  /** Open one: the caller marks it read and follows its link. */
  onOpen: (id: string) => void;
  /** `POST /v1/notifications/read-all`; offered while any is unread. */
  onReadAll: () => void;
  /** Notification settings. */
  onSettings: () => void;
  onBack: () => void;
  /** The time "5 minutes ago" counts from; now by default. */
  now?: number;
  /** With the user door: the calls the member's AI clients and keys asked first, oldest first. */
  asks?: readonly AskItem[];
  onApprove?: (id: string) => void;
  onDecline?: (id: string) => void;
  answering?: Answering;
}

const noop = () => {};

/** The in-app list: what waits for an answer first, unread ones in weight, mark all read, settings. */
export function NotificationsView(props: NotificationsViewProps) {
  const { items, onOpen, onReadAll, onSettings, onBack, now } = props;
  const { asks = [], onApprove = noop, onDecline = noop, answering } = props;
  const t = useT();
  const { locale } = useLocale();
  const unread = items.some((item) => !item.read);
  return (
    <AccountFrame
      title={t('shell.account.notifications.title')}
      onBack={onBack}
      actions={
        <IconButton
          icon="settings"
          label={t('shell.account.notifications.settings')}
          onPress={onSettings}
        />
      }
    >
      <AsksList
        asks={asks}
        onApprove={onApprove}
        onDecline={onDecline}
        now={now ?? Date.now()}
        {...(answering ? { answering } : {})}
      />
      {unread ? (
        <Button variant="ghost" size="sm" icon="check" onPress={onReadAll}>
          {t('shell.account.notifications.readAll')}
        </Button>
      ) : null}
      <NotificationList
        items={items}
        onOpen={onOpen}
        empty={t('shell.account.notifications.empty')}
        unreadLabel={t('shell.account.notifications.unread')}
        locale={locale}
        {...(now === undefined ? {} : { now })}
      />
    </AccountFrame>
  );
}
