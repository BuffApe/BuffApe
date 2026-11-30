// The full-screen prototype's toolbar, as design tools have it: exit, the way to look (Play one
// device, or Overview of every screen), the app, the device, the tools, zoom, the panels and
// "Plan a change".
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Select } from '../../../components/Select.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { type FsTool, type FsView, TOOLS } from './fsViews.ts';
import type { LoopSample } from './types.ts';

const TOOL_ICON: Record<FsTool, IconName> = {
  interact: 'play',
  select: 'mouse-pointer',
  comment: 'message-square',
  draw: 'pencil',
  area: 'layers',
};
const DEVICE_ICON = { phone: 'smartphone', tablet: 'smartphone', desktop: 'monitor' } as const;

function Devices({ device }: { device: FsView['device'] }) {
  const t = useT();
  return (
    <fieldset
      aria-label={t('studio.loop.proto.device')}
      style={{
        display: 'flex',
        gap: 'var(--space-1)',
        border: 0,
        margin: 0,
        padding: 0,
        minWidth: 0,
      }}
    >
      {(['phone', 'tablet', 'desktop'] as const).map((d) => (
        <IconButton
          key={d}
          icon={DEVICE_ICON[d]}
          label={t(`studio.loop.proto.device.${d === 'phone' ? 'mobile' : d}`)}
          pressed={device === d}
          size="sm"
        />
      ))}
    </fieldset>
  );
}

function Tools({ tool: current }: { tool: FsTool }) {
  const t = useT();
  return (
    <div
      role="toolbar"
      aria-label={t('studio.loop.fs.tools')}
      style={{ display: 'flex', gap: 'var(--space-1)' }}
    >
      {TOOLS.map((tool) => (
        <IconButton
          key={tool}
          icon={TOOL_ICON[tool]}
          label={t(`studio.loop.fs.tool.${tool}`)}
          pressed={current === tool}
          size="sm"
        />
      ))}
    </div>
  );
}

function Views({ view }: { view: FsView }) {
  const t = useT();
  return (
    <>
      <Tabs
        label={t('studio.loop.fs.view')}
        value={view.mode}
        onChange={() => {}}
        tabs={[
          ['play', t('studio.loop.fs.play')],
          ['overview', t('studio.loop.fs.overview')],
        ]}
      />
      <Tabs
        label={t('studio.loop.fs.app')}
        value={view.app}
        onChange={() => {}}
        tabs={[
          ['patient', t('studio.loop.proto.show.patient')],
          ['console', t('studio.loop.proto.show.console')],
        ]}
      />
    </>
  );
}

export function FsToolbar({ sample, view }: { sample: LoopSample; view: FsView }) {
  const t = useT();
  const { proto, fs } = sample;
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 'var(--space-3)',
        padding: 'var(--space-2) var(--space-4)',
        background: 'var(--surface-page)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <Button size="sm" variant="ghost" icon="x">
        {t('studio.loop.fs.exit')}
      </Button>
      <strong style={{ color: 'var(--text-strong)' }}>
        <span translate="no" style={{ fontFamily: 'var(--font-mono)' }}>
          {proto.change.id}
        </span>{' '}
        <Chip size="sm" icon="shield-check" tone="brand">
          v2
        </Chip>
      </strong>
      <Views view={view} />
      <Devices device={view.device} />
      <span style={{ flex: 1 }} />
      <Tools tool={view.tool} />
      <Select
        label={t('studio.loop.fs.zoom')}
        labelHidden
        size="sm"
        value="fit"
        onChange={() => {}}
        options={[
          { value: 'fit', label: t('studio.loop.fs.fit') },
          { value: '50', label: '50%' },
          { value: '100', label: '100%' },
        ]}
      />
      <Button size="sm" icon="sparkles">
        {t('studio.loop.fs.planButton')}
        {view.planning && (
          <Chip size="sm" tone="neutral">
            {fs.marks.length}
          </Chip>
        )}
      </Button>
    </header>
  );
}
