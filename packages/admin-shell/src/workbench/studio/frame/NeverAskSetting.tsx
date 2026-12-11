// "Skip permission prompts" (`neverAsk`): its own row under the levels, only while Autopilot is the
// selected level, off by default, with its plain warning once on. The agent still asks about the
// product; only the permission prompts go. The server keeps it only with Autopilot, once saved.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { toneVars } from '../../../components/tone.ts';

const warn = toneVars('attention');

interface Props {
  on: boolean;
  /** Absent without the settings right, or while the level is chosen elsewhere. */
  onChange?: (on: boolean) => void;
  /** Its save is on its way: the switch shows the press and takes no other until it is answered. */
  busy?: boolean;
  /** The agent's name, as the level rows say it. */
  agent: string;
}

export function NeverAskSetting({ on, onChange, busy, agent }: Props) {
  const t = useT();
  const label = t('studio.level.neverAsk.label');
  return (
    <div
      data-never-ask={on ? 'on' : 'off'}
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        paddingInline: 'var(--space-4)',
        paddingBlockEnd: on ? 'var(--space-3)' : 0,
        borderRadius: 'var(--radius-control)',
        border: 'var(--border-width-control) solid var(--border-control)',
      }}
    >
      <SettingRow first label={label} help={t('studio.level.neverAsk.help', { agent })}>
        <Switch
          on={on}
          label={label}
          onChange={onChange}
          disabled={!onChange}
          busy={busy}
          touchTarget
        />
      </SettingRow>
      {on && (
        // A standing warning drawn as a banner, not an alert: the sheet keeps one alert for its save.
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 'var(--space-3)',
            padding: 'var(--space-3) var(--space-4)',
            background: warn.tint,
            border: `var(--border-width-hairline) solid ${warn.border}`,
            borderRadius: 'var(--radius-panel)',
            color: 'var(--text-body)',
          }}
        >
          <span style={{ color: warn.ink, paddingBlockStart: 'var(--space-1)' }}>
            <Icon name="triangle-alert" />
          </span>
          <p style={{ margin: 0, display: 'grid', gap: 'var(--space-1)', minInlineSize: 0 }}>
            {/* The attention ink stays on the icon: on its tint it is too light for words. */}
            <strong style={{ color: 'var(--text-strong)' }}>
              {t('studio.level.neverAsk.warnTitle', { agent })}
            </strong>
            <span style={{ fontSize: 'var(--font-size-body-sm)' }}>
              {t('studio.level.neverAsk.warning')}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
