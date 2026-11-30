// Inbox › Alerts: operations alerts read from the inbox, newest first. A daily-cap alert names its
// purpose and day in the reader's language, and opening it goes to that purpose in AI › Profiles,
// where its cap is set. The address keeps the tab.
import { listInbox } from '@buffcore/contracts/inbox';
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../admin-context.ts';
import { usePagedRoute } from '../../hooks.ts';
import { useOpen } from '../people/navigate.ts';
import { AlertsView } from './AlertsView.tsx';
import { listState, useQueueAddress } from './queue-address.tsx';
import { useLookup } from './queue-lookup.ts';
import { alertRow, capPurpose } from './queue-map.ts';

export const PROFILES_PATH = '/ai/profiles';

/** A daily-cap alert in words: the purpose, and the day (as the database counts it, in UTC). */
function useCapWords() {
  const t = useT();
  const { locale } = useLocale();
  return (purpose: string, raisedAt: string) => ({
    title: t('admin.inbox.alert.dailyCap.title', { purpose }),
    detail: t('admin.inbox.alert.dailyCap.detail', {
      day: formatDate(locale, raisedAt, { dateStyle: 'medium', timeZone: 'UTC' }),
    }),
  });
}

export function AlertsScreen() {
  const { api } = useAdmin();
  const { list } = useQueueAddress();
  const go = useOpen();
  const alerts = usePagedRoute(api, listInbox, {
    kind: 'alert',
    status: list.tab === 'open' ? 'open' : 'resolved',
    limit: 25,
  });
  const lookup = useLookup();
  const words = useCapWords();
  return (
    <AlertsView
      alerts={alerts.items.map((row) => alertRow(row, lookup, words))}
      tab={list.tab}
      onTab={list.onTab}
      onOpen={(alert) => {
        const row = alerts.items.find((r) => r.id === alert.id);
        const purpose = row && capPurpose(row.ref);
        if (purpose) go(PROFILES_PATH, { purpose });
      }}
      hasMore={alerts.hasMore}
      loadingMore={alerts.loadingMore}
      onMore={alerts.more}
      state={listState(alerts)}
    />
  );
}
