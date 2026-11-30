// Admin › Operators and roles: list; add by email with roles; change roles; disable; while
// passkeys are required, reset another operator's sign-in. Owner only.
import { signInSettings } from '@buffcore/config';
import {
  addOperator,
  listOperators,
  resetOperatorSignIn,
  updateOperator,
} from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { useFormat, useRoleLabel } from '../../hooks.ts';
import { AddOperatorSheet } from './AddOperatorSheet.tsx';
import { OperatorsView } from './OperatorsView.tsx';
import type { Operator, Status } from './types.ts';

/** The container: reads the list, asks before every write, and sends it. */
export function OperatorsScreen() {
  const t = useT();
  const { api, me, product } = useAdmin();
  const required = signInSettings(product).operators.passkeys === 'require';
  const roleLabel = useRoleLabel();
  const f = useFormat();
  const describe = useDescribeError();
  const list = useRoute(api, listOperators, {});
  const add = useAction(api, addOperator, [listOperators.path]);
  const update = useAction(api, updateOperator, [listOperators.path]);
  const reset = useAction(api, resetOperatorSignIn, [listOperators.path]);
  // Adding someone without an account is the common mistake: say what to do instead.
  const confirm = useConfirm((e) =>
    e instanceof ApiCallError && e.code === 'not_found' && e.details?.email
      ? t('admin.operators.noAccount')
      : describe(e),
  );
  const [selected, setSelected] = useState<string>();
  const [adding, setAdding] = useState(false);
  const labels = (roles: readonly string[]) => f.list(roles.map(roleLabel));

  const onSubmitAdd = (email: string, roles: string[]) => {
    setAdding(false);
    confirm.ask({
      title: t('admin.operators.confirmAdd.title', { email }),
      changes: [
        t('admin.operators.confirmAdd.change', { email, roles: labels(roles) }),
        t('admin.operators.confirmAdd.twoStep'),
      ],
      undo: t('admin.operators.confirmAdd.undo'),
      ok: t('admin.operators.add'),
      done: t('admin.operators.confirmAdd.done'),
      run: () => add.mutateAsync({ body: { email, roles } }),
    });
  };
  const onSaveRoles = (op: Operator, roles: string[]) =>
    confirm.ask({
      title: t('admin.operators.confirmRoles.title', { name: op.name || op.email }),
      changes: [
        t('admin.operators.confirmRoles.change', { from: labels(op.roles), to: labels(roles) }),
      ],
      undo: t('admin.operators.confirmRoles.undo'),
      ok: t('admin.operators.saveRoles'),
      done: t('admin.operators.confirmRoles.done'),
      run: () => update.mutateAsync({ params: { userId: op.userId }, body: { roles } }),
    });
  const onSetStatus = (op: Operator, status: Status) => {
    const name = op.name || op.email;
    const disabling = status === 'disabled';
    confirm.ask({
      title: t(
        disabling ? 'admin.operators.confirmDisable.title' : 'admin.operators.confirmEnable.title',
        { name },
      ),
      changes: disabling
        ? [
            t('admin.operators.confirmDisable.change', { name }),
            t('admin.operators.confirmDisable.kept'),
          ]
        : [t('admin.operators.confirmEnable.change', { name, roles: labels(op.roles) })],
      undo: t(
        disabling ? 'admin.operators.confirmDisable.undo' : 'admin.operators.confirmEnable.undo',
      ),
      ok: t(disabling ? 'admin.operators.disable' : 'admin.operators.enable'),
      danger: disabling,
      done: t(
        disabling ? 'admin.operators.confirmDisable.done' : 'admin.operators.confirmEnable.done',
      ),
      run: () => update.mutateAsync({ params: { userId: op.userId }, body: { status } }),
    });
  };

  const onResetSignIn = (op: Operator) => {
    const name = op.name || op.email;
    confirm.ask({
      title: t('admin.operators.reset.confirm', { name }),
      changes: [
        t('admin.operators.reset.removes'),
        t('admin.operators.reset.ends'),
        t('admin.operators.reset.next'),
      ],
      undo: t('admin.operators.reset.undo'),
      ok: t('admin.operators.reset.ok'),
      danger: true,
      done: t('admin.operators.reset.done', { name }),
      run: () => reset.mutateAsync({ params: { operatorId: op.userId } }),
    });
  };

  return (
    <Page
      actionBar={
        <ActionBar
          primary={
            <Button icon="user-plus" onClick={() => setAdding(true)} disabled={!list.data}>
              {t('admin.operators.add')}
            </Button>
          }
        />
      }
    >
      {confirm.notice}
      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {list.data.items.some((o) => !o.twoFactorEnabled && o.status === 'active') && (
            <Banner tone="info">{t('admin.operators.twoStepNote')}</Banner>
          )}
          <OperatorsView
            operators={list.data.items}
            availableRoles={list.data.availableRoles}
            selfId={me.user.id}
            selectedId={selected}
            onSelect={setSelected}
            onSaveRoles={onSaveRoles}
            onSetStatus={onSetStatus}
            {...(required ? { onResetSignIn, passkeyCounts: list.data.passkeyCounts ?? {} } : {})}
          />
        </>
      )}
      {adding && list.data && (
        <AddOperatorSheet
          availableRoles={list.data.availableRoles}
          onCancel={() => setAdding(false)}
          onSubmit={onSubmitAdd}
        />
      )}
      {confirm.dialog}
    </Page>
  );
}
