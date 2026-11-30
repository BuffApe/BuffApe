import type { StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { DesignApprove } from '../studio/loop/DesignApprove.tsx';
import { useDesignApproval } from '../studio/loop/useDesignApproval.ts';
import type { StudioActions } from './actions.ts';
import { protoView } from './prototype.ts';

export function WorkApproval({
  state,
  actions,
  change,
  version,
  narrow,
}: {
  state: StudioState;
  actions: StudioActions;
  change: string;
  version: number;
  narrow: boolean;
}) {
  const t = useT();
  const view = protoView(state, change, { version });
  const signing = useDesignApproval(`${change}:${view.version}`);
  const approve = actions.approvePrototype;
  return (
    <DesignApprove
      compact={narrow ? 'phone' : 'desktop'}
      label={t('studio.loop.proto.approve', { version: view.version })}
      needsRight={view.needsRight}
      result={signing.result}
      why={view.approvalWhy}
      onClick={approve && (() => void signing.approve(() => approve(change, version)))}
    />
  );
}
