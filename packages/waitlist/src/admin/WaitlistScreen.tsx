// The console's waitlist: the view wired to its routes. Inviting asks first (it emails people and
// can't be undone); a batch sent reloads the counts and the list.
import {
  ErrorState,
  Loading,
  useAdmin,
  useConfirm,
  useDescribeError,
  usePagedRoute,
} from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { getSummary, inviteNext, listEntries } from '../contract.ts';
import { WaitlistView } from './WaitlistView.tsx';

const NONE = { waiting: 0, unconfirmed: 0, invited: 0, sources: [] };

export function WaitlistScreen() {
  const t = useT();
  const { api } = useAdmin();
  const summary = useRoute(api, getSummary, {});
  const entries = usePagedRoute(api, listEntries, { limit: 50 });
  const invite = useAction(api, inviteNext, [listEntries.path, getSummary.path]);
  const confirm = useConfirm(useDescribeError());
  const [count, setCount] = useState('');
  const failed = summary.error ?? entries.error;
  const ask = () => {
    const wanted = Number(count);
    confirm.ask({
      title: t('waitlist.admin.inviteTitle'),
      changes: [t('waitlist.admin.confirmChange', { count: wanted })],
      undo: t('waitlist.admin.confirmUndo'),
      ok: t('waitlist.admin.invite', { count: wanted }),
      run: () => invite.mutateAsync({ body: { count: wanted } }).then(() => setCount('')),
    });
  };
  return (
    <>
      <WaitlistView
        summary={summary.data ?? NONE}
        entries={entries.items}
        count={count}
        onCount={setCount}
        onInvite={ask}
        inviting={invite.isPending}
        {...(invite.data ? { invitedNow: invite.data.invited } : {})}
        hasMore={entries.hasMore}
        loadingMore={entries.loadingMore}
        onMore={entries.more}
        state={
          failed ? (
            <ErrorState
              error={failed}
              onRetry={() => {
                void summary.refetch();
                entries.refetch();
              }}
            />
          ) : summary.isPending || entries.isPending ? (
            <Loading />
          ) : undefined
        }
      />
      {confirm.dialog}
    </>
  );
}
