// The top bar, one row: the product, the development level as a quiet chip, and the settings gear
// (the level, this computer's pages, help), the light and dark control (showing the mode the page is
// really in) and the agent's panel. A control the studio has not built is left out, not explained.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import type { StudioFrameProps, StudioPage, StudioProduct } from '../types.ts';
import { LevelChip } from './LevelChip.tsx';
import { Place } from './Place.tsx';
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

/** Where the work is: the branch in mono on a quiet fill. */
const where = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'calc(var(--space-1) * 1.5)',
  blockSize: 'calc(var(--space-6) + var(--space-1))',
  paddingInline: 'var(--space-2)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-hover)',
  color: 'var(--text-muted)',
  fontSize: 'var(--font-size-label)',
} as const;

/** The top bar's icon buttons: 40 px, plain. */
const iconSize = {
  width: 'calc(var(--control-sm) + var(--space-1))',
  height: 'calc(var(--control-sm) + var(--space-1))',
};

/** The workbench's name and the project. The branch shows only when it is not main. */
function ProductBar({
  product,
  compact,
  onProject,
}: {
  product: StudioProduct;
  compact: boolean;
  onProject?: () => void;
}) {
  const t = useT();
  const name = (
    <span
      data-chrome-line=""
      translate="no"
      title={product.name}
      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
    >
      {product.name}
    </span>
  );
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minInlineSize: 0,
        flex: '0 1 auto',
      }}
    >
      {!compact && (
        <strong
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 'var(--font-size-body)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-strong)',
          }}
        >
          {t('studio.frame.title')}
        </strong>
      )}
      {onProject ? (
        <Button
          onClick={onProject}
          variant="ghost"
          size="sm"
          iconEnd="chevron-down"
          aria-label={t('studio.frame.project', { name: product.name })}
          style={{
            minInlineSize: 0,
            fontWeight: 'var(--weight-medium)',
            color: 'var(--text-strong)',
            borderRadius: 0,
            borderInlineStart: compact
              ? undefined
              : 'var(--border-width-hairline) solid var(--border-hairline)',
          }}
        >
          {name}
        </Button>
      ) : (
        <strong
          style={{
            minInlineSize: 0,
            display: 'inline-flex',
            color: 'var(--text-strong)',
            fontWeight: 'var(--weight-medium)',
            ...(!compact && {
              paddingInlineStart: 'var(--space-3)',
              borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
            }),
          }}
        >
          {name}
        </strong>
      )}
      {!compact && product.branch !== 'main' && (
        <span style={where}>
          <Icon name="git-branch" size="var(--icon-sm)" />
          <span
            translate="no"
            title={t('studio.frame.branch')}
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-body)' }}
          >
            {product.branch}
          </span>
        </span>
      )}
    </span>
  );
}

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
      <ProductBar product={product} compact={compact} onProject={onProject} />
      {reviewer ? (
        <Chip icon="eye">{t('studio.drawn.reviewer', { name: reviewer })}</Chip>
      ) : (
        <LevelChip
          level={level}
          onLevel={onLevel}
          agent={agentName}
          compact={compact}
          open={levelOpen}
          onOpen={setLevelOpen}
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
