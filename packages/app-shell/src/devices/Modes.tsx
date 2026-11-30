import { type ReactNode, useMemo } from 'react';
import { type Shell, ShellContext } from '../context.ts';
import { Loading } from '../states.tsx';
import { type DeviceMode, useDeviceMode, useDeviceState } from './mode.ts';
import { ProfileMode } from './ProfileMode.tsx';
import { EndSession } from './Unset.tsx';

/**
 * The shell's states by the device's mode: loading until the stored grant is read; with a grant,
 * profile mode once the fonts are `ready` (the picker, then `app` as the profile picked, or the
 * paused notice when it was paused); once the member's own device was removed, ending the session
 * stored on it; otherwise `children`, the member's way in.
 */
export function DeviceModes(props: { ready: boolean; app: ReactNode; children: ReactNode }) {
  const { ready, app, children } = props;
  const devices = useDeviceMode();
  const { loaded, record, profile, paused } = useDeviceState(devices);
  if (!loaded) return <Loading />;
  if (record?.kind === 'grant') {
    if (!ready) return <Loading />;
    return (
      <ProfileMode key={record.secret} own={record.own} profile={profile} paused={paused}>
        {app}
      </ProfileMode>
    );
  }
  if (record?.kind === 'end-session') return <EndSession />;
  return children;
}

/** The shell for `useShell()`, with the device's mode (always `member` without `devices`). */
export function ShellProvider(props: {
  shell: Omit<Shell, 'mode'>;
  devices: DeviceMode | null;
  children: ReactNode;
}) {
  const { shell, devices, children } = props;
  const { record } = useDeviceState(devices);
  const mode = record?.kind === 'grant' ? 'profile' : 'member';
  const value = useMemo<Shell>(() => ({ ...shell, mode }), [shell, mode]);
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
