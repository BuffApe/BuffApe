// Switching the `apps` switch off (maintenance mode): its own question, with an optional "back by"
// time sent with the switch (`?backBy=`), which the apps' notice and the switch's row then show.
import { listSwitches, MAINTENANCE_SWITCH, switchOff } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { type ReactNode, useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Banner } from '../../components/Banner.tsx';
import { useDescribeError } from '../../components/states.tsx';
import { AppsSwitchDialog, type BackByChoice, backByAt } from './AppsSwitchDialog.tsx';

export function useAppsOff() {
  const { api } = useAdmin();
  const t = useT();
  const describe = useDescribeError();
  const off = useAction(api, switchOff, [listSwitches.path]);
  const [asking, setAsking] = useState<{ now: string } | null>(null);
  const [backBy, setBackBy] = useState<BackByChoice>('');
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);

  const close = () => {
    setAsking(null);
    setError(undefined);
  };
  const ok = async () => {
    if (!asking) return;
    setError(undefined);
    // The time is counted from when the Owner says yes, not from when the question opened.
    const at = backByAt(backBy, new Date().toISOString());
    try {
      await off.mutateAsync({
        params: { switch: MAINTENANCE_SWITCH },
        query: at ? { backBy: at } : {},
      });
      setDone(true);
      close();
    } catch (e) {
      setError(describe(e));
    }
  };

  const dialog: ReactNode = asking ? (
    <AppsSwitchDialog
      backBy={backBy}
      onBackBy={setBackBy}
      now={asking.now}
      busy={off.isPending}
      {...(error ? { error } : {})}
      onOk={() => void ok()}
      onCancel={close}
    />
  ) : null;
  const notice: ReactNode = done ? (
    <Banner tone="success" onDismiss={() => setDone(false)}>
      {t('admin.switches.confirm.offDone', { key: MAINTENANCE_SWITCH })}
    </Banner>
  ) : null;

  return {
    ask: () => {
      setBackBy('');
      setError(undefined);
      setDone(false);
      setAsking({ now: new Date().toISOString() });
    },
    dialog,
    notice,
  };
}
