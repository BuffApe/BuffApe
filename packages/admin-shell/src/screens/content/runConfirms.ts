// What starting and cancelling a run ask before they are sent: what it makes and spends, or what
// stops, what stays, and that it can't be resumed. The container adds the write (`run`); the
// prototype's scene shows the cancel words.
import { useT } from '@buffcore/i18n/react';
import { useFormat } from '../../hooks.ts';
import type { ConfirmWords } from './confirms.ts';
import type { RunDetail, RunEstimate } from './generation-types.ts';

export function useRunConfirms() {
  const t = useT();
  const f = useFormat();
  return {
    start: (title: string, estimate: RunEstimate | null | undefined): ConfirmWords => ({
      title: t('admin.generation.start.confirmTitle', { title }),
      changes: [
        t('admin.generation.start.makesSet', { title }),
        estimate
          ? t('admin.generation.start.spends', { cost: f.microUsd(estimate.costMicro) })
          : t('admin.generation.start.spendsUnknown'),
        t('admin.generation.start.review'),
      ],
      undo: t('admin.generation.start.undo'),
      ok: t('admin.generation.start.ok'),
    }),
    cancel: (run: Pick<RunDetail, 'displayId' | 'setTitle' | 'costMicro'>): ConfirmWords => ({
      title: t('admin.generation.cancel.title', { id: run.displayId }),
      changes: [
        t('admin.generation.cancel.stops'),
        t('admin.generation.cancel.kept', { title: run.setTitle }),
        t('admin.generation.cancel.cost', { cost: f.microUsd(run.costMicro) }),
      ],
      undo: t('admin.generation.cancel.undo'),
      danger: true,
      ok: t('admin.generation.cancel.ok'),
      done: t('admin.generation.cancel.done', { id: run.displayId }),
    }),
  };
}
