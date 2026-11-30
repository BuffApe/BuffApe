// One account, read from the API. Opening it is a named sensitive read: the page says it's recorded.
// Members who haven't confirmed their address get "Resend the email check", asked first (v0.6).
import { getAccount, resendEmailCheck } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { Button } from '../../components/Button.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { AccountInbox } from './AccountInbox.tsx';
import { AccountProfiles } from './AccountProfiles.tsx';
import { AccountView } from './AccountView.tsx';
import { usePeopleActions } from './action-confirms.ts';
import { coreAccountTabs } from './tabs/core-tabs.ts';

export interface AccountScreenProps {
  accountId: string;
  /** The open product tab (`?tab=`). */
  tab: string | undefined;
  onTab: (key: string | undefined) => void;
  onBack: () => void;
}

export function AccountScreen({ accountId, tab, onTab, onBack }: AccountScreenProps) {
  const t = useT();
  const { api, product, people } = useAdmin();
  // A sensitive read: every opening is recorded, so it's never served from the cache.
  const account = useRoute(api, getAccount, { params: { accountId } }, { staleTime: 0 });
  // Sending a code changes nothing on this page: nothing is read again (another audited read).
  const resend = useAction(api, resendEmailCheck, []);
  const confirm = useConfirm(useDescribeError());
  const actions = usePeopleActions();
  const back = (
    <Button variant="ghost" icon="arrow-left" onClick={onBack}>
      {t('admin.people.accounts.back')}
    </Button>
  );
  const members = account.data?.members ?? [];
  const onResend = (userId: string) => {
    const member = members.find((m) => m.userId === userId);
    if (!member) return;
    confirm.ask({
      ...actions.resend(member),
      run: () => resend.mutateAsync({ params: { accountId, userId } }),
    });
  };
  return (
    <Page audit actions={back} {...(account.data ? { title: account.data.displayId } : {})}>
      {account.isPending ? (
        <Loading />
      ) : account.error ? (
        <ErrorState error={account.error} onRetry={() => void account.refetch()} />
      ) : (
        <>
          {confirm.notice}
          <AccountView
            account={account.data}
            tabs={[...people.accountTabs, ...coreAccountTabs(product)]}
            tab={tab}
            onTab={onTab}
            inbox={<AccountInbox accountId={accountId} />}
            emailCheck={{
              unconfirmed: members.filter((m) => !m.emailVerified).map((m) => m.userId),
              onResend,
            }}
            {...(product.features.includes('profiles')
              ? { profiles: <AccountProfiles accountId={accountId} /> }
              : {})}
          />
          {confirm.dialog}
        </>
      )}
    </Page>
  );
}
