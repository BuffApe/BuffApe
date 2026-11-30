import { useId } from 'react';
import { Button, type ButtonProps } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';

/** A waiting button points to its visible reason. */
export function ReasonButton({ why, ...button }: ButtonProps & { why?: string }) {
  const id = useId();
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
