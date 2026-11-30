// Operations › Kill switches, read from the API: every switch, and switching one off or on after
// asking (an always-human Owner action the server records). Switching `apps` off (maintenance)
// asks its own question, with an optional "back by". The console's banner reads the same list, so
// it follows each change.
import {
  listSwitches,
  MAINTENANCE_SWITCH,
  type SwitchRow,
  switchOff,
  switchOn,
} from '@buffcore/contracts/ops';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { useNames } from '../inbox/useNames.ts';
import { useSwitchConfirms } from './confirms.ts';
import { KillSwitchesView } from './KillSwitchesView.tsx';
import { useAppsOff } from './useAppsOff.tsx';

export function KillSwitchesScreen() {
  const { api } = useAdmin();
  const names = useNames();
  const switches = useRoute(api, listSwitches, {});
  const off = useAction(api, switchOff, [listSwitches.path]);
  const on = useAction(api, switchOn, [listSwitches.path]);
  const confirm = useConfirm(useDescribeError());
  const apps = useAppsOff();
  const words = useSwitchConfirms();
  const params = (row: SwitchRow) => ({ params: { switch: row.key } });

  return (
    <KillSwitchesView
      switches={switches.data?.items ?? []}
      names={names}
      onOff={(row) =>
        row.key === MAINTENANCE_SWITCH
          ? apps.ask()
          : confirm.ask({ ...words.off(row), run: () => off.mutateAsync(params(row)) })
      }
      onOn={(row) => confirm.ask({ ...words.on(row), run: () => on.mutateAsync(params(row)) })}
      notice={confirm.notice ?? apps.notice}
      overlay={confirm.dialog ?? apps.dialog}
      {...(switches.isPending
        ? { state: <Loading /> }
        : switches.error
          ? { state: <ErrorState error={switches.error} onRetry={() => void switches.refetch()} /> }
          : {})}
    />
  );
}
