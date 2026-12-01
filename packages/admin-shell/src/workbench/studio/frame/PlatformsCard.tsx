import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { chatCard } from './AllowFolderCard.tsx';
import type { TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';
import { folderButtonStyle } from './TurnControls.tsx';

/** `ape enable|disable <platform>`, as the agent's recorded command runs it (never its prose). */
const PLATFORM_COMMAND =
  /(?:^|&&|;|\|\|)\s*(?:(?:pnpm|npm|yarn)\s+(?:exec\s+|run\s+)?|npx\s+|pnpx\s+)?ape\s+(?:enable|disable)\s+(?:ios|android|web)\b/i;

/** The refused call was the agent changing a platform. */
export function isPlatformCommand(tool: NonNullable<PanelMessage['tool']>): boolean {
  return tool.verb === 'ran' && tool.targets.some((target) => PLATFORM_COMMAND.test(target));
}

type Wanted = { ios: boolean; android: boolean };

/** The three platforms as switches, and a way to Setup with them chosen. It changes nothing. */
export function PlatformsCard({
  turn,
}: {
  turn: TurnControls & { onPlatforms: NonNullable<TurnControls['onPlatforms']> };
}) {
  const t = useT();
  const [wanted, setWanted] = useState<Wanted | undefined>(turn.platforms);
  return (
    <li>
      <div style={chatCard}>
        <p
          style={{
            ...bodyText,
            margin: 0,
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-strong)',
          }}
        >
          {t('studio.frame.platforms.title')}
        </p>
        <p style={{ margin: 0 }}>{t('studio.frame.platforms.why')}</p>
        {wanted && (
          <div>
            <SettingRow
              first
              label={t('studio.start.where.web')}
              help={t('studio.frame.platforms.webAlways')}
            >
              <Switch on disabled touchTarget label={t('studio.start.where.web')} />
            </SettingRow>
            {(['ios', 'android'] as const).map((p) => (
              <SettingRow key={p} label={t(`studio.start.where.${p}`)}>
                <Switch
                  on={wanted[p]}
                  touchTarget
                  label={t(`studio.start.where.${p}`)}
                  onChange={(on) => setWanted({ ...wanted, [p]: on })}
                />
              </SettingRow>
            ))}
          </div>
        )}
        <Button
          size="lg"
          variant="primary"
          icon="settings"
          style={{ ...folderButtonStyle, inlineSize: '100%' }}
          onClick={() => turn.onPlatforms(wanted)}
        >
          {t('studio.frame.platforms.change')}
        </Button>
        <p style={{ ...captionText, margin: 0, fontWeight: 'normal' }}>
          {t('studio.frame.platforms.fine')}
        </p>
      </div>
    </li>
  );
}
