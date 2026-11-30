import {
  getOperatorAlerts,
  type OperatorAlerts,
  setOperatorAlerts,
} from '@buffcore/contracts/notifications';
import { useEffect, useState } from 'react';
import { useAdmin } from '../admin-context.ts';
import { canUse } from '../registry.ts';
import type { AlertsRowProps } from './AlertsRow.tsx';

/**
 * The operator's alerts (BR4) for `AlertsRow`, to an operator who can see Status; null for
 * anyone else, and until they are read. Each switch saves on its tap: it moves at once, and
 * goes back, saying so, when the save fails.
 */
export function useAlerts(): AlertsRowProps | null {
  const { api, me } = useAdmin();
  const may = canUse(me.operator?.roles ?? [], getOperatorAlerts);
  const [alerts, setAlerts] = useState<OperatorAlerts | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (may) void api.call(getOperatorAlerts, {}).then(setAlerts, () => undefined);
  }, [api, may]);
  if (!alerts) return null;
  const change = (patch: Partial<OperatorAlerts>) => {
    setAlerts({ ...alerts, ...patch });
    setFailed(false);
    api.call(setOperatorAlerts, { body: patch }).then(setAlerts, () => {
      setAlerts(alerts);
      setFailed(true);
    });
  };
  return {
    ...alerts,
    failed,
    onUrgent: (urgent) => change({ urgent }),
    onDigest: (digest) => change({ digest }),
  };
}
