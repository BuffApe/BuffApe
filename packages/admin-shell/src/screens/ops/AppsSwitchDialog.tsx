// Switching the `apps` switch off (maintenance mode) asks first, as every switch does, and picks an
// optional "back by" time for the apps' fixed, translated notice. The console keeps working.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { Select } from '../../components/Select.tsx';
import { useFormat } from '../../hooks.ts';

/** How long from now the notice says the apps are back; `''` says no time. */
export const BACK_BY_MINUTES = ['', '30', '60', '120', '240', '480'] as const;
export type BackByChoice = (typeof BACK_BY_MINUTES)[number];

/** The time a choice names, from `now` (ISO); null for no time. */
export function backByAt(choice: BackByChoice, now: string): string | null {
  if (!choice) return null;
  return new Date(Date.parse(now) + Number(choice) * 60_000).toISOString();
}

export interface AppsSwitchDialogProps {
  backBy: BackByChoice;
  onBackBy: (choice: BackByChoice) => void;
  /** Now, as the console's clock says (ISO), to show the time a choice names. */
  now: string;
  busy?: boolean;
  error?: string;
  onOk: () => void;
  onCancel: () => void;
}

export function AppsSwitchDialog({
  backBy,
  onBackBy,
  now,
  busy,
  error,
  onOk,
  onCancel,
}: AppsSwitchDialogProps) {
  const t = useT();
  const f = useFormat();
  const at = backByAt(backBy, now);
  return (
    <ConfirmDialog
      title={t('admin.switches.apps.title')}
      changes={[
        t('admin.switches.apps.notice'),
        t('admin.switches.apps.sessions'),
        t('admin.switches.apps.console'),
        t('admin.switches.confirm.reach'),
      ]}
      undo={t('admin.switches.apps.undo')}
      ok={t('admin.switches.apps.ok')}
      danger
      busy={busy ?? false}
      {...(error ? { error } : {})}
      onOk={onOk}
      onCancel={onCancel}
    >
      <Select
        label={t('admin.switches.apps.backBy')}
        value={backBy}
        options={BACK_BY_MINUTES.map((m) => ({
          value: m,
          label: m
            ? t('admin.switches.apps.in', { minutes: Number(m) })
            : t('admin.switches.apps.noTime'),
        }))}
        onChange={(v) => onBackBy(v as BackByChoice)}
        help={
          at
            ? t('admin.switches.apps.backByHelp', { date: f.dateTime(at) })
            : t('admin.switches.apps.noTimeHelp')
        }
      />
    </ConfirmDialog>
  );
}
