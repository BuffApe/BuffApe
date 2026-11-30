import { listDevices, removeDevice } from '@buffcore/contracts/devices';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { Loading, Offline } from '../states.tsx';
import { DevicesView } from './DevicesView.tsx';
import { useAccountId, useProfileNames } from './wiring.ts';

export interface DevicesScreenProps {
  /** Set up another device (the shell's devices flow). */
  onAdd: () => void;
  onBack: () => void;
  /** The device showing this screen, when it is one of the account's. */
  currentDeviceId?: string;
}

/** The account's devices in profile mode, wired: list them, and remove one after asking. */
export function DevicesScreen({ onAdd, onBack, currentDeviceId }: DevicesScreenProps) {
  const { api } = useShell();
  const accountId = useAccountId();
  const names = useProfileNames(accountId);
  const devices = useRoute(
    api,
    listDevices,
    { params: { accountId: accountId ?? '' } },
    { enabled: Boolean(accountId) },
  );
  const remove = useAction(api, removeDevice, [listDevices.path]);
  const [asked, setAsked] = useState<string>();

  if (devices.error) return <Offline onRetry={() => void devices.refetch()} />;
  if (accountId && devices.isPending) return <Loading />;
  const close = () => {
    setAsked(undefined);
    remove.reset();
  };
  return (
    <DevicesView
      devices={(devices.data?.items ?? []).map((d) => ({
        id: d.id,
        name: d.name,
        profiles: d.profileIds.flatMap((id) => names.get(id) ?? []),
        lastSeenAt: d.lastSeenAt,
        current: d.id === currentDeviceId,
      }))}
      onRemove={(id) => {
        remove.reset();
        setAsked(id);
      }}
      {...(asked
        ? {
            removing: {
              id: asked,
              busy: remove.isPending,
              failed: remove.isError,
              onCancel: close,
              onConfirm: () =>
                remove.mutate(
                  { params: { deviceId: asked } },
                  { onSuccess: () => setAsked(undefined) },
                ),
            },
          }
        : {})}
      onAdd={onAdd}
      onBack={onBack}
    />
  );
}
