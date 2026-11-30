// What switching a kill switch off or on asks first: what stops or starts again (for a module, its
// own description says what answers instead), that every server follows within seconds, and the
// undo. The dialog adds that it's recorded. The container adds the write (`run`); scenes show the
// same words.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import type { ConfirmWords } from '../content/confirms.ts';

type Switch = Pick<SwitchRow, 'key' | 'kind' | 'description'>;

export function useSwitchConfirms() {
  const t = useT();
  return {
    off: ({ key, kind, description }: Switch): ConfirmWords => ({
      title: t('admin.switches.confirm.offTitle', { key }),
      changes: [
        kind === 'purpose'
          ? t('admin.switches.confirm.offPurpose', { key })
          : t('admin.switches.confirm.offModule', { key, description }),
        t('admin.switches.confirm.reach'),
      ],
      undo: t('admin.switches.confirm.offUndo'),
      ok: t('admin.switches.switchOff'),
      danger: true,
      done: t('admin.switches.confirm.offDone', { key }),
    }),
    on: ({ key, kind }: Switch): ConfirmWords => ({
      title: t('admin.switches.confirm.onTitle', { key }),
      changes: [
        kind === 'purpose'
          ? t('admin.switches.confirm.onPurpose', { key })
          : t('admin.switches.confirm.onModule', { key }),
        t('admin.switches.confirm.reach'),
      ],
      undo: t('admin.switches.confirm.onUndo'),
      ok: t('admin.switches.switchOn'),
      done: t('admin.switches.confirm.onDone', { key }),
    }),
  };
}
