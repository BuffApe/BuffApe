// Operations › Status, read from the status route: what the server checked, as it answered.
// "Check again" asks again; the states are the server's, so Unknown stays Unknown.
import { getStatus } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useNavigate } from '@tanstack/react-router';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useFormat } from '../../hooks.ts';
import { StatusView } from './StatusView.tsx';
import { statusView } from './status-map.ts';

const NOTHING = {
  checkedAt: new Date(0).toISOString(),
  processes: [],
  stores: [],
  traffic: [],
  backups: [],
};

export function StatusScreen() {
  const { api } = useAdmin();
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const status = useRoute(api, getStatus, {});
  const refetch = () => void status.refetch();
  // A module's line opens its own screen.
  const open = (screen: string) => void navigate({ to: screen } as never);
  return (
    <StatusView
      {...(status.data ? statusView(status.data, t, f.list, open) : NOTHING)}
      onRefresh={refetch}
      refreshing={status.isFetching}
      {...(status.isPending
        ? { state: <Loading /> }
        : status.error
          ? { state: <ErrorState error={status.error} onRetry={refetch} /> }
          : {})}
    />
  );
}
