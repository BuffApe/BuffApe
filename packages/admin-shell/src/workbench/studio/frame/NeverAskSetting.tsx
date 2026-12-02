// "Never ask": a switch inside the Autopilot card, only while Autopilot is the chosen level, off by
// default, with its plain warning once on. The server keeps it only with Autopilot and lets it hold
// only once saved.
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
}

export function NeverAskSetting({ on, onChange }: Props) {
  const t = useT();
  const label = t('studio.level.neverAsk.label');
  return (
    <div data-never-ask={on ? 'on' : 'off'} style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <SettingRow first label={label} help={t('studio.level.neverAsk.help')}>
        <Switch on={on} label={label} onChange={onChange} disabled={!onChange} touchTarget />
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
            <strong style={{ color: warn.ink }}>{t('studio.level.neverAsk.warnTitle')}</strong>
            <span style={{ fontSize: 'var(--font-size-body-sm)' }}>
              {t('studio.level.neverAsk.warning')}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
