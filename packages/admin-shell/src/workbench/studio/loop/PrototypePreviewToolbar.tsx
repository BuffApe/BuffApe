import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { JourneyChoices, Options, PreviewMenu } from './PrototypePreviewMenus.tsx';
import { PrototypeUnavailable } from './PrototypeUnavailable.tsx';
import type { Left, PlayableJourney } from './prototype-bridge.ts';
import { prototypePanelId, usePrototypePanel } from './prototype-focus.ts';
import type { DataState, ProtoView } from './protoView.ts';

type Device = NonNullable<ProtoView['device']>;
type MenuName = 'journeys' | 'options';
export type PreviewGroup = { role?: string; journeys: readonly PlayableJourney[] };

export interface PreviewToolbarProps {
  product: string;
  groups: readonly PreviewGroup[];
  left?: readonly Left[];
  journey?: string;
  device: Device;
  data?: DataState;
  dataStates?: readonly DataState[];
  href?: string;
  onPlay?: (id: string) => void;
  ready?: boolean;
  onDevice?: (device: Device) => void;
  onData?: (data: DataState) => void;
  initialMenu?: MenuName;
}

export function PreviewToolbar({
  narrow,
  initialMenu,
  ...props
}: PreviewToolbarProps & { narrow: boolean }) {
  const t = useT();
  const [menu, setMenu] = useState<MenuName | 'signin' | undefined>(initialMenu);
  const close = usePrototypePanel(menu, () => setMenu(undefined));
  const unavailable = props.ready === false;
  const toggle = (name: MenuName) => {
    if (menu === name) close();
    else setMenu(name);
  };
  const current = props.groups
    .flatMap((group) => group.journeys)
    .find((j) => j.key === props.journey);
  return (
    <div
      data-prototype-header
      data-prototype-focus-group="toolbar"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-4)',
        minInlineSize: 0,
      }}
    >
      <div
        style={{ position: 'relative', display: 'flex', minWidth: 0, flex: narrow ? 1 : undefined }}
      >
        <Button
          variant="secondary"
          icon="list-checks"
          iconEnd="chevron-down"
          data-journey-picker
          data-prototype-trigger="journeys"
          aria-expanded={menu === 'journeys'}
          aria-disabled={unavailable || undefined}
          onClick={unavailable ? undefined : () => toggle('journeys')}
          style={{
            minInlineSize: 'var(--control-md)',
            maxInlineSize: '100%',
            flex: narrow ? 1 : undefined,
            ...(unavailable && {
              background: 'var(--surface-sunken)',
              color: 'var(--text-disabled)',
              cursor: 'default',
            }),
          }}
        >
          <span
            title={current?.title}
            style={{
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {current?.title ?? t('simple.try')}
          </span>
        </Button>
        {menu === 'journeys' && (
          <PreviewMenu
            id={prototypePanelId('journeys')}
            title={t('simple.try')}
            narrow={narrow}
            onClose={close}
          >
            <JourneyChoices
              {...props}
              onSelect={(id) => {
                close();
                props.onPlay?.(id);
              }}
            />
          </PreviewMenu>
        )}
      </div>
      <div style={{ position: 'relative' }}>
        <IconButton
          icon="sliders-horizontal"
          data-prototype-trigger="options signin"
          label={t('simple.options')}
          variant="secondary"
          pressed={menu === 'options'}
          aria-expanded={menu === 'options'}
          onClick={() => toggle('options')}
        />
        {menu === 'options' && (
          <PreviewMenu
            id={prototypePanelId('options')}
            end
            title={t('simple.options')}
            narrow={narrow}
            onClose={close}
          >
            <Options
              {...props}
              narrow={narrow}
              close={close}
              onHelp={() => {
                close();
                setMenu('signin');
              }}
            />
          </PreviewMenu>
        )}
      </div>
      {menu === 'signin' && (
        <Sheet
          id={prototypePanelId('signin')}
          title={t('simple.options.signin')}
          onClose={close}
          manageFocus={false}
        >
          <PrototypeUnavailable
            status="cookies"
            product={props.product}
            href={props.href}
            onOpen={close}
          />
        </Sheet>
      )}
    </div>
  );
}
