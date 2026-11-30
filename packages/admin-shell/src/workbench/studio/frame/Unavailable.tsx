import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useId, useState } from 'react';
import { IconButton } from '../../../components/IconButton.tsx';
import { captionText } from '../../../components/styles.ts';

/**
 * An unavailable control with its reason one tap away: a small "why" beside it opens the reason in
 * place. Reading a reason never activates the control, and the reason always describes it for screen
 * readers. `compact` (a rail too narrow for the "why") keeps only the described control.
 */
export function Unavailable({
  control,
  cause,
  reason,
  compact = false,
  children,
}: {
  control: string;
  cause: 'notBuilt' | 'warns' | 'builtIn' | 'rights' | 'unknown';
  reason: ReactNode;
  compact?: boolean;
  children: (describedBy: string) => ReactNode;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const words = (
    <>
      <strong>{t(`studio.unavailable.cause.${cause}`)}</strong> {reason}
    </>
  );
  if (compact)
    return (
      <>
        {children(id)}
        <span id={id} hidden>
          {words}
        </span>
      </>
    );
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)', minInlineSize: 0 }}>
      <span
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', minInlineSize: 0 }}
      >
        <span style={{ flex: 1, minInlineSize: 0 }}>{children(id)}</span>
        <IconButton
          icon="info"
          size="sm"
          label={t('studio.unavailable.why', { control })}
          aria-expanded={open}
          aria-controls={`${id}-why`}
          onClick={() => setOpen(!open)}
        />
      </span>
      <span id={id} hidden>
        {words}
      </span>
      {open && (
        <span
          id={`${id}-why`}
          style={{
            ...captionText,
            fontWeight: 'var(--weight-regular)',
            display: 'grid',
            gap: 'var(--space-1)',
            padding: 'var(--space-2) var(--space-3)',
            borderRadius: 'var(--radius-control)',
            background: 'var(--surface-sunken)',
            overflowWrap: 'anywhere',
          }}
        >
          {words}
        </span>
      )}
    </div>
  );
}
