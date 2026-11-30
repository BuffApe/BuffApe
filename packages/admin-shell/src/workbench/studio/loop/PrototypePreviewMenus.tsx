import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { captionText } from '../../../components/styles.ts';
import { LeftOut } from './PrototypeLeftOut.tsx';
import type { PreviewToolbarProps } from './PrototypePreviewToolbar.tsx';

export function PreviewMenu({
  id,
  title,
  narrow,
  end,
  onClose,
  children,
}: {
  id: string;
  title: string;
  narrow: boolean;
  end?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (narrow)
    return (
      <Sheet id={id} title={title} onClose={onClose} manageFocus={false}>
        {children}
      </Sheet>
    );
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-label={title}
      style={{
        position: 'absolute',
        insetBlockStart: '100%',
        insetInlineEnd: end ? 0 : undefined,
        insetInlineStart: end ? undefined : 0,
        marginBlockStart: 'var(--space-1)',
        zIndex: 5,
        inlineSize: 'max-content',
        minInlineSize: 'var(--width-margin)',
        maxInlineSize: 'calc(var(--width-margin) * 1.4)',
        maxBlockSize: 'calc(100dvh - var(--space-20) * 3)',
        overflow: 'auto',
        boxSizing: 'border-box',
        padding: 'var(--space-3)',
        background: 'var(--surface-panel)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-overlay)',
        boxShadow: 'var(--shadow-overlay)',
        color: 'var(--text-body)',
      }}
    >
      {children}
    </section>
  );
}

function Item({
  icon,
  selected,
  disabled,
  onClick,
  children,
  title,
  journey,
}: {
  icon?: IconName;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  journey?: string;
}) {
  return (
    <Button
      variant={selected ? 'tonal' : 'ghost'}
      icon={icon}
      fullWidth
      aria-current={selected ? 'true' : undefined}
      disabled={disabled}
      onClick={onClick}
      data-journey-choice={journey}
      title={title}
      style={{
        justifyContent: 'flex-start',
        textAlign: 'start',
        overflowWrap: 'anywhere',
        paddingBlock: 'var(--space-1)',
        boxSizing: 'border-box',
      }}
    >
      <span style={{ flex: 1, minInlineSize: 0 }}>{children}</span>
      {selected && <Icon name="check" size="var(--icon-sm)" />}
    </Button>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3
      style={{
        ...captionText,
        margin: 0,
        padding: 'var(--space-2) var(--space-3) var(--space-1)',
        fontWeight: 'var(--weight-bold)',
      }}
    >
      {children}
    </h3>
  );
}

const rule = (
  <hr
    style={{
      border: 0,
      borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      margin: 'var(--space-2) 0',
    }}
  />
);

export function JourneyChoices({
  groups,
  left,
  journey,
  onPlay,
  onSelect,
}: PreviewToolbarProps & { onSelect: (id: string) => void }) {
  const t = useT();
  if (groups.length === 0)
    return (
      <>
        <p style={{ margin: 0 }}>{t('studio.prototype.none')}</p>
        <LeftOut left={left} />
      </>
    );
  const choices = groups.map((group, index) => {
    const label = group.role ? t('simple.try.for', { role: group.role }) : t('simple.try.other');
    return (
      <section key={group.role ?? ''} aria-label={label}>
        {index > 0 && rule}
        <Heading>{label}</Heading>
        {group.journeys.map((choice) => (
          <Item
            key={choice.key}
            journey={choice.key}
            title={choice.title}
            selected={choice.key === journey}
            disabled={!onPlay}
            onClick={() => onSelect(choice.key)}
          >
            <span translate="no">{choice.title}</span>
          </Item>
        ))}
      </section>
    );
  });
  return (
    <>
      {choices}
      <LeftOut left={left} />
    </>
  );
}

const DEVICES = ['mobile', 'tablet', 'desktop'] as const;
const DATA = ['full', 'empty', 'loading', 'error'] as const;

export function Options({
  device,
  data,
  dataStates,
  narrow,
  onDevice,
  onData,
  onHelp,
  close,
}: PreviewToolbarProps & { narrow: boolean; onHelp: () => void; close: () => void }) {
  const t = useT();
  return (
    <>
      {!narrow && (
        <>
          <section aria-label={t('simple.device')}>
            <Heading>{t('simple.device')}</Heading>
            {DEVICES.map((choice) => (
              <Item
                key={choice}
                selected={choice === device}
                disabled={!onDevice}
                onClick={() => {
                  onDevice?.(choice);
                  close();
                }}
              >
                {t(`simple.device.${choice === 'mobile' ? 'phone' : choice}`)}
              </Item>
            ))}
          </section>
          {rule}
        </>
      )}
      <section aria-label={t('simple.options.data')}>
        <Heading>{t('simple.options.data')}</Heading>
        {DATA.map((state) => (
          <Item
            key={state}
            selected={state === data}
            disabled={!onData || !dataStates?.includes(state)}
            title={
              !onData || !dataStates?.includes(state) ? t('simple.data.unavailable') : undefined
            }
            onClick={() => {
              onData?.(state);
              close();
            }}
          >
            {t(`simple.data.${state}`)}
          </Item>
        ))}
      </section>
      {rule}
      <Item icon="circle-help" onClick={onHelp}>
        {t('simple.options.signin')}
      </Item>
    </>
  );
}
