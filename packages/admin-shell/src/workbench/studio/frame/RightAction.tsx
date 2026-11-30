import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button, type ButtonProps } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';

export type StudioRight = 'approve' | 'merge' | 'release' | 'settings';

/** A host can explain a disabled action without hiding the action from its viewer. */
export function RightAction({ needsRight, ...button }: ButtonProps & { needsRight?: StudioRight }) {
  const t = useT();
  const id = useId();
  if (!needsRight) return <Button {...button} />;
  return (
    <span style={{ display: 'inline-grid', gap: 'var(--space-1)', justifyItems: 'start' }}>
      <Button
        {...button}
        disabled={!!needsRight || button.disabled}
        aria-describedby={needsRight ? id : undefined}
      />
      {needsRight && (
        <span id={id} style={captionText}>
          {t('studio.drawn.needs', { right: t(`studio.drawn.right.${needsRight}`) })}
        </span>
      )}
    </span>
  );
}
