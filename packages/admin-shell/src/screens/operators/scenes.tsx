// Admin › Operators with passkeys required, for prototype scenes: an Owner resetting another
// operator's sign-in, and the question asked first. Development only: exported through
// `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { OperatorDetail } from './OperatorDetail.tsx';
import { OperatorsView, type OperatorsViewProps } from './OperatorsView.tsx';

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface OperatorsResetSceneProps
  extends Omit<OperatorsViewProps, 'onSelect' | 'onSaveRoles' | 'onSetStatus' | 'onResetSignIn'> {
  /** Asking before resetting the sign-in of the operator with this user ID. */
  asking?: string;
  /** Only the selected operator, without the list: the list's columns need more than a phone. */
  detailOnly?: boolean;
}

/** Operators with "Reset sign-in" on the selected operator, and the question before it. */
export function OperatorsResetScene({
  asking,
  detailOnly = false,
  ...list
}: OperatorsResetSceneProps) {
  const t = useT();
  const who = list.operators.find((o) => o.userId === asking);
  const selected = list.operators.find((o) => o.userId === list.selectedId);
  const name = who ? who.name || who.email : '';
  return (
    <Page>
      {selected && detailOnly ? (
        <OperatorDetail
          operator={selected}
          availableRoles={list.availableRoles}
          isSelf={selected.userId === list.selfId}
          onSaveRoles={noop}
          onSetStatus={noop}
          onResetSignIn={noop}
          {...(list.passkeyCounts?.[selected.userId] !== undefined
            ? { passkeys: list.passkeyCounts[selected.userId] }
            : {})}
        />
      ) : (
        <OperatorsView
          {...list}
          onSelect={noop}
          onSaveRoles={noop}
          onSetStatus={noop}
          onResetSignIn={noop}
        />
      )}
      {who && (
        <ConfirmDialog
          title={t('admin.operators.reset.confirm', { name })}
          changes={[
            t('admin.operators.reset.removes'),
            t('admin.operators.reset.ends'),
            t('admin.operators.reset.next'),
          ]}
          undo={t('admin.operators.reset.undo')}
          ok={t('admin.operators.reset.ok')}
          danger
          onOk={noop}
          onCancel={noop}
        />
      )}
    </Page>
  );
}
