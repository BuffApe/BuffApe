// People › Account › Devices, wired: the account's devices in profile mode by name (who set each
// up, the profiles it may act as), and removing one after asking (an audited write).
import { adminListDevices, adminRemoveDevice } from '@buffcore/contracts/devices';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../../admin-context.ts';
import { useConfirm } from '../../../components/ConfirmDialog.tsx';
import { useDescribeError } from '../../../components/states.tsx';
import { usePeopleConfirms } from './confirms.ts';
import { DevicesView } from './DevicesView.tsx';
import { useAccountNames } from './names.ts';
import { waiting } from './reads.tsx';
import type { DeviceRow } from './types.ts';

export function DevicesTab({ id }: { id: string }) {
  const { api } = useAdmin();
  const names = useAccountNames(id);
  const list = useRoute(api, adminListDevices, { params: { accountId: id } });
  const remove = useAction(api, adminRemoveDevice, [adminListDevices.path]);
  const confirm = useConfirm(useDescribeError());
  const words = usePeopleConfirms();
  const devices: DeviceRow[] = (list.data?.items ?? []).map((d) => ({
    id: d.id,
    name: d.name,
    profiles: d.profileIds.map(names.profile).filter((name) => name !== null),
    pairedAt: d.createdAt,
    pairedBy: names.member(d.createdBy),
    lastSeenAt: d.lastSeenAt,
  }));
  return (
    <DevicesView
      devices={devices}
      onRemove={(device) =>
        confirm.ask({
          ...words.remove(device),
          run: () => remove.mutateAsync({ params: { deviceId: device.id } }),
        })
      }
      notice={confirm.notice}
      overlay={confirm.dialog}
      {...waiting([list, ...names.reads])}
    />
  );
}
