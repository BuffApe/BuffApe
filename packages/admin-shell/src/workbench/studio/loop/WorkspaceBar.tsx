// The workspace's bar: what you look at (Customer app | Console, Mobile | Tablet | Desktop, Rotate
// for the tablet) and what a click on the app does (Select | Comment | Draw | Area).
import { useT } from '@buffcore/i18n/react';
import { visuallyHidden } from '../../../components/field.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Segmented } from '../frame/Segmented.tsx';
import type { ProtoView } from './protoView.ts';
import { useWorkspace, WORKSPACE_TOOLS, type WorkspaceTool } from './workspace-state.tsx';

type Device = NonNullable<ProtoView['device']>;
type Orientation = NonNullable<ProtoView['orientation']>;
export const TOOL_ICON: Record<WorkspaceTool, IconName> = {
  select: 'mouse-pointer',
  comment: 'message-square',
  draw: 'pencil',
  area: 'layers',
};
export const DEVICE_ICON: Record<Device, IconName> = {
  mobile: 'smartphone',
  tablet: 'tablet',
  desktop: 'monitor',
};

/** An icon and its word; on a phone-wide studio the word is for screen readers only. */
function Labelled({ icon, text, short }: { icon: IconName; text: string; short?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
      <Icon name={icon} size="var(--icon-sm)" />
      {short ? <span style={visuallyHidden}>{text}</span> : text}
    </span>
  );
}

export function WorkspaceBar({
  device,
  orientation,
  narrow,
  onDevice,
  onOrientation,
}: {
  device: Device;
  orientation: Orientation;
  narrow: boolean;
  onDevice?: (device: Device) => void;
  onOrientation?: (orientation: Orientation) => void;
}) {
  const t = useT();
  const space = useWorkspace();
  return (
    <div
      data-workspace-bar
      data-prototype-focus-group="toolbar"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-2) var(--space-3)',
        padding: 'var(--space-2) var(--space-4)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        background: 'var(--surface-page)',
        minInlineSize: 0,
      }}
    >
      <Segmented
        label={t('studio.workspace.where')}
        value={space.app}
        tall={narrow}
        onChange={space.setApp}
        options={[
          {
            value: 'app',
            label: <Labelled icon="smartphone" text={t('studio.workspace.app')} />,
          },
          {
            value: 'console',
            label: <Labelled icon="monitor" text={t('studio.workspace.console')} />,
          },
        ]}
      />
      <Segmented
        label={t('studio.workspace.device')}
        value={device}
        tall={narrow}
        onChange={onDevice}
        options={(['mobile', 'tablet', 'desktop'] as const).map((choice) => ({
          value: choice,
          label: (
            <Labelled
              icon={DEVICE_ICON[choice]}
              text={t(`studio.workspace.device.${choice}`)}
              short={narrow}
            />
          ),
        }))}
      />
      {device === 'tablet' && (
        <IconButton
          icon="rotate-ccw"
          size={narrow ? 'md' : 'sm'}
          label={t('studio.workspace.rotate')}
          pressed={orientation === 'landscape'}
          disabled={!onOrientation}
          onClick={() => onOrientation?.(orientation === 'landscape' ? 'portrait' : 'landscape')}
        />
      )}
      <span style={{ flex: 1 }} />
      <div
        role="toolbar"
        aria-label={t('studio.workspace.tools')}
        style={{ display: 'flex', gap: 'var(--space-1)' }}
      >
        {WORKSPACE_TOOLS.map((tool) => (
          <IconButton
            key={tool}
            icon={TOOL_ICON[tool]}
            label={t(`studio.workspace.tool.${tool}`)}
            pressed={space.tool === tool}
            size={narrow ? 'md' : 'sm'}
            variant="secondary"
            // The console is not pictured yet: the line above the device says so.
            disabled={space.app === 'console' && tool !== 'select'}
            onClick={() => space.setTool(tool)}
          />
        ))}
      </div>
    </div>
  );
}
