// The top bar, one row: the mark and the product, the development level as a quiet pill with its
// menu, and the settings gear (the level, this computer's pages, help), the light and dark control
// (showing the mode the page is really in) and the agent's panel. A control the studio has not
// built is left out, not explained.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { TopCommunity } from '../community/TopCommunity.tsx';
import type { StudioFrameProps, StudioPage } from '../types.ts';
import { ModePill } from './ModePill.tsx';
import { Place } from './Place.tsx';
import { ProductMark } from './ProductMark.tsx';
import { SettingsSheet } from './SettingsSheet.tsx';

type TopBarProps = Pick<
  StudioFrameProps,
  | 'onProject'
  | 'onHelp'
  | 'product'
  | 'level'
  | 'onLevel'
  | 'dark'
  | 'onDark'
  | 'panelOpen'
  | 'onPanel'
  | 'reviewer'
  | 'places'
  | 'settingsOpen'
  | 'language'
> & {
  /** The default agent's name, for the level's rows. */
  agentName?: string;
  compact: boolean;
  bounded?: boolean;
  page?: StudioPage;
  onGo?: (page: StudioPage) => void;
};

/** The top bar's icon buttons: 40 px, plain. */
const iconSize = {
  width: 'calc(var(--control-sm) + var(--space-1))',
  height: 'calc(var(--control-sm) + var(--space-1))',
};

export function TopBar({
  product,
  level,
  onLevel,
  agentName,
  dark,
  onDark,
  panelOpen = true,
  onPanel,
  compact,
  bounded,
  reviewer,
  onProject,
  onHelp,
  places,
  page,
  onGo,
  settingsOpen = false,
  language,
}: TopBarProps) {
  const t = useT();
  const [levelOpen, setLevelOpen] = useState(false);
  const [settings, setSettings] = useState(settingsOpen);
  return (
    <header
      data-studio-top-bar={bounded ? '' : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        boxSizing: 'border-box',
        minBlockSize: 'var(--height-top-bar)',
        paddingBlock: 'var(--space-2)',
        paddingInline: 'var(--space-4) var(--space-3)',
        background: 'var(--surface-canvas)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        minWidth: 0,
      }}
    >
      <ProductMark product={product} compact={compact} onProject={onProject} />
      {reviewer ? (
        <Chip icon="eye">{t('studio.drawn.reviewer', { name: reviewer })}</Chip>
      ) : (
        <ModePill
          level={level}
          onLevel={onLevel}
          agent={agentName}
          compact={compact}
          sheet={levelOpen}
          onSheet={setLevelOpen}
        />
      )}
      <span style={{ flex: 1 }} />
      {!reviewer && (
        <IconButton
          icon="settings"
          label={t('studio.frame.settings')}
          style={iconSize}
          aria-expanded={settings}
          onClick={() => setSettings(true)}
        />
      )}
      <IconButton
        icon={dark ? 'moon' : 'sun'}
        label={t('studio.frame.dark')}
        style={iconSize}
        pressed={dark}
        quiet
        disabled={!onDark}
        onClick={onDark}
      />
      {!compact && !reviewer && (
        <IconButton
          icon="message-square"
          label={t('studio.frame.panel')}
          style={iconSize}
          pressed={panelOpen}
          quiet
          disabled={!onPanel}
          onClick={onPanel}
        />
      )}
      <TopCommunity />
      <Place id="top.end" />
      {settings && (
        <SettingsSheet
          level={level}
          product={product}
          places={places}
          page={page}
          language={language}
          onClose={() => setSettings(false)}
          onLevel={() => {
            setSettings(false);
            setLevelOpen(true);
          }}
          onGo={
            onGo &&
            ((to) => {
              setSettings(false);
              onGo(to);
            })
          }
          onHelp={
            onHelp &&
            (() => {
              setSettings(false);
              onHelp();
            })
          }
        />
      )}
    </header>
  );
}
