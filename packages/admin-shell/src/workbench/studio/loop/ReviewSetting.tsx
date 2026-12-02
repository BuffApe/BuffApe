// Settings › Agents: the fresh look before Save, on by default. Kept in plan/agents.md with the
// other agent settings; off, no second agent reads the planning steps.
import { useT } from '@buffcore/i18n/react';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { Switch } from '../../../components/Switch.tsx';

export interface ReviewSettingProps {
  on: boolean;
  /** Absent without the settings right. */
  onChange?: (on: boolean) => void;
}

export function ReviewSetting({ on, onChange }: ReviewSettingProps) {
  const t = useT();
  const label = t('studio.fresh.setting.label');
  return (
    <div
      style={{
        padding: '0 var(--space-5)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <SettingRow first label={label} help={t('studio.fresh.setting.help')}>
        <Switch on={on} label={label} onChange={onChange} disabled={!onChange} touchTarget />
      </SettingRow>
    </div>
  );
}
