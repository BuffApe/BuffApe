// The console's banner while any kill switch is off, over every screen, for the Owner (the only
// one who may read the switches). It reads the list Kill switches changes, so it follows each
// change, and asks again each minute for changes made elsewhere. It says nothing while the list
// can't be read.
import { listSwitches } from '@buffcore/contracts/ops';
import { useRoute } from '@buffcore/sdk/react';
import type { ReactNode } from 'react';
import { useAdmin } from '../admin-context.ts';
import { SwitchesOff } from '../screens/ops/SwitchesOff.tsx';

/** Kill switches' place in the console: `operations.switches` (core-sections.ts). */
export const SWITCHES_SCREEN = 'operations.switches';

export function SwitchesBanner({
  onOpen,
  children,
}: {
  /** Opens Kill switches; absent on Kill switches itself. */
  onOpen?: (() => void) | undefined;
  children: ReactNode;
}) {
  const { api } = useAdmin();
  const switches = useRoute(api, listSwitches, {}, { refetchInterval: 60_000 });
  const off = (switches.data?.items ?? []).filter((s) => s.off);
  return (
    <SwitchesOff off={off} {...(onOpen ? { onOpen } : {})}>
      {children}
    </SwitchesOff>
  );
}
