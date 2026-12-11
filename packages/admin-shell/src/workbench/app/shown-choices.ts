import type { AutoChoice, StudioState } from '@buffcore/contracts/workbench';
import { useState } from 'react';

/**
 * The Autopilot choices the page shows. A read that answers `work` unknown (Git late or failed)
 * keeps the last known choices on screen; the next read with `work` known replaces them, none
 * included. Display only: merges, the coding gate and approvals read `state.work`, never this.
 */
export function useShownChoices(work: StudioState['work']): readonly AutoChoice[] | undefined {
  const [held, hold] = useState(work?.autopilot);
  if (work && work.autopilot !== held) hold(work.autopilot);
  return work ? work.autopilot : held;
}
