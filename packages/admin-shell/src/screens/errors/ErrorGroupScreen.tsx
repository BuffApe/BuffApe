// One error group, with resolve, ignore and reopen.
import { getErrorGroup, listErrorGroups, setErrorStatus } from '@buffcore/contracts/errors';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { ErrorGroupView } from './ErrorGroupView.tsx';
import type { ErrorStatus } from './types.ts';

export function ErrorGroupScreen({ groupId, onBack }: { groupId: string; onBack: () => void }) {
  const t = useT();
  const { api } = useAdmin();
  const describe = useDescribeError();
  const detail = useRoute(api, getErrorGroup, { params: { groupId } });
  const setStatus = useAction(api, setErrorStatus, [listErrorGroups.path, getErrorGroup.path]);
  const confirm = useConfirm(describe);
  const group = detail.data?.group;

  const ask = (to: ErrorStatus) => {
    if (!group) return;
    const from = t(`admin.errors.status.${group.status}`);
    confirm.ask({
      title: t(`admin.errors.confirm.${to}.title`),
      changes: [
        t('admin.errors.confirm.change', { from, to: t(`admin.errors.status.${to}`) }),
        t(`admin.errors.confirm.${to}.effect`),
      ],
      undo: t(`admin.errors.confirm.${to}.undo`),
      ok: t(`admin.errors.actions.${to}`),
      done: t(`admin.errors.confirm.${to}.done`),
      run: () => setStatus.mutateAsync({ params: { groupId }, body: { status: to } }),
    });
  };

  const back = (
    <Button variant="ghost" icon="arrow-left" onClick={onBack}>
      {t('admin.errors.back')}
    </Button>
  );
  const primary =
    group?.status === 'open' ? (
      <Button icon="check" onClick={() => ask('resolved')}>
        {t('admin.errors.actions.resolved')}
      </Button>
    ) : group ? (
      <Button icon="rotate-ccw" onClick={() => ask('open')}>
        {t('admin.errors.actions.open')}
      </Button>
    ) : null;
  const secondary =
    group?.status === 'open' ? (
      <Button variant="secondary" onClick={() => ask('ignored')}>
        {t('admin.errors.actions.ignored')}
      </Button>
    ) : null;

  return (
    <Page actions={back} actionBar={<ActionBar secondary={secondary} primary={primary} />}>
      {confirm.notice}
      {detail.isPending ? (
        <Loading />
      ) : detail.error ? (
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      ) : (
        <ErrorGroupView group={detail.data.group} events={detail.data.events} />
      )}
      {confirm.dialog}
    </Page>
  );
}
