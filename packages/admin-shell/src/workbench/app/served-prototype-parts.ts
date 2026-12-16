import type { Chat } from '@buffcore/contracts/workbench';
import type { useT } from '@buffcore/i18n/react';
import type { PrototypeChecks } from '../studio/loop/PrototypeVersionBar.tsx';
import type { useDesignApproval } from '../studio/loop/useDesignApproval.ts';
import type { usePrototypeRecord } from '../studio/loop/usePrototypeRecord.ts';
import type { StudioActions } from './actions.ts';
import type { protoView } from './prototype.ts';
import type { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';

/** What the simple bar says about the checks: reading, running, unavailable or failed. */
export function prototypeChecks({
  actions,
  snapshot,
  prototypeTurn,
  change,
}: {
  actions: StudioActions;
  snapshot: Pick<
    ReturnType<typeof usePrototypeSnapshot>,
    'pending' | 'reply' | 'loading' | 'empty'
  > & {
    own: boolean;
  };
  prototypeTurn?: Pick<Chat, 'work' | 'state' | 'change'>;
  change: string;
}): PrototypeChecks | undefined {
  if (!actions.prototypeHome) return;
  if (snapshot.pending || snapshot.reply?.status === 'running') return { phase: 'running' };
  if (actions.snapshot && snapshot.own) {
    if (snapshot.loading) return { phase: 'reading' };
    if (!snapshot.reply && !snapshot.empty) return { phase: 'unavailable' };
  }
  if (snapshot.reply?.status !== 'failed') return;
  return {
    phase: 'failed',
    count: snapshot.reply.problemCount ?? snapshot.reply.problems?.length,
    fixing:
      prototypeTurn?.state === 'running' &&
      prototypeTurn.work === 'design' &&
      prototypeTurn.change === change,
  };
}

/** The page's view, with the record and approval feedback the hooks hold. */
export function feedbackView(
  view: ReturnType<typeof protoView>,
  recording: ReturnType<typeof usePrototypeRecord>,
  signing: ReturnType<typeof useDesignApproval>,
  t: ReturnType<typeof useT>,
): ReturnType<typeof protoView> {
  return {
    ...view,
    record: {
      ...recording.result,
      why: signing.result.busy ? t('studio.loop.design.approving') : recording.result.why,
    },
    approvalResult: signing.result,
  };
}
