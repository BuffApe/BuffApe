import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, type ReactNode, useId } from 'react';
import { captionText } from '../../../components/styles.ts';

/** A group of unavailable choices shares one reason directly below its controls. */
export function ControlReason({
  disabled,
  children,
  why,
  style,
}: {
  disabled?: boolean;
  children: ReactNode;
  why?: string;
  style?: CSSProperties;
}) {
  const t = useT();
  const id = useId();
  return (
    <fieldset
      aria-describedby={disabled ? id : undefined}
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        minWidth: 0,
        margin: 0,
        padding: 0,
        border: 0,
        ...style,
      }}
    >
      {children}
      {disabled && (
        <span id={id} style={captionText}>
          {why ?? t('studio.loop.design.why.unavailable')}
        </span>
      )}
    </fieldset>
  );
}
