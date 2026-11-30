// People › Account › Messages, wired: the account's delivery log, newest first. Each row comes
// with its kind's name and the recipient's name from the server; someone gone shows as gone.
import { adminListDeliveries } from '@buffcore/contracts/notifications';
import { useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../../admin-context.ts';
import { usePagedRoute } from '../../../hooks.ts';
import { MessagesView } from './MessagesView.tsx';
import { LoadMore, waiting } from './reads.tsx';
import type { MessageRow } from './types.ts';

export function MessagesTab({ id }: { id: string }) {
  const t = useT();
  const { api } = useAdmin();
  const list = usePagedRoute(api, adminListDeliveries, { limit: 50 }, { accountId: id });
  const messages: MessageRow[] = list.items.map((m) => ({
    id: m.id,
    label: m.label,
    channel: m.channel,
    to: m.to ?? t('admin.people.gone'),
    locale: m.locale,
    at: m.at,
    status: m.status,
    reason: m.reason,
    heldUntil: m.heldUntil,
    title: m.title,
  }));
  return (
    <>
      <MessagesView messages={messages} {...waiting([list])} />
      <LoadMore list={list} />
    </>
  );
}
