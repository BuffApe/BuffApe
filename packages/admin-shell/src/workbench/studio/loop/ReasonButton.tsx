import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button, type ButtonProps } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';

/** A button that waits says why, in one line its name points to; with no reason, a plain button. */
export function ReasonButton({ why, ...button }: ButtonProps & { why?: string }) {
  const id = useId();
  const t = useT();
  why ??= button.disabled ? t('studio.loop.planning.why.unavailable') : undefined;
  if (!why) return <Button {...button} />;
  return (
    <span style={{ display: 'inline-grid', gap: 'var(--space-1)', justifyItems: 'end' }}>
      <Button {...button} disabled aria-describedby={id} />
      <span id={id} style={captionText}>
        {why}
      </span>
    </span>
  );
}
