// Settings › Agents: the fresh look before Save, on by default. Kept in plan/agents.md with the
// other agent settings; off, no second agent reads the planning steps.
import { useT } from '@buffcore/i18n/react';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { captionText } from '../../../components/styles.ts';

export interface ReviewSettingProps {
  on: boolean;
  /** Absent without the settings right. */
  onChange?: (on: boolean) => void;
  /** Its save is on its way: the switch shows the press and takes no other until it is answered. */
  busy?: boolean;
  /** Why the last press did not save, in the server's words when it gave them. */
  refusal?: string;
}

export function ReviewSetting({ on, onChange, busy, refusal }: ReviewSettingProps) {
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
        <Switch
          on={on}
          label={label}
          onChange={onChange}
          disabled={!onChange}
          busy={busy}
          touchTarget
        />
      </SettingRow>
      <p
        role="status"
        style={{
          ...captionText,
          margin: 0,
          paddingBlockEnd: busy || refusal ? 'var(--space-3)' : 0,
          color: busy ? 'var(--text-muted)' : 'var(--error-ink)',
        }}
      >
        {busy ? t('studio.fresh.setting.saving') : refusal}
      </p>
    </div>
  );
}
