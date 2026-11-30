import { type CSSProperties, type ReactNode, useId, useState } from 'react';
import { Button } from './Button.tsx';

export interface DisclosureProps {
  /** A plain label, translated by the caller through t(). */
  summary: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
}

const summaryStyle: CSSProperties = {
  justifyContent: 'flex-start',
  textAlign: 'start',
  minHeight: 'max(var(--control-md), var(--target))',
  paddingInline: 'var(--space-2)',
  paddingBlock: 'var(--space-2)',
};
const regionStyle: CSSProperties = {
  padding: 'var(--space-3)',
  marginInlineStart: 'var(--space-3)',
  borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
  overflowWrap: 'anywhere',
};

/** A summary button and its detail. Native button activation keeps keyboard focus in place. */
export function Disclosure({
  summary,
  children,
  open,
  onOpenChange,
  defaultOpen = false,
}: DisclosureProps) {
  const id = useId();
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const expanded = open ?? localOpen;
  const toggle = () => {
    if (open === undefined) setLocalOpen(!expanded);
    onOpenChange?.(!expanded);
  };
  return (
    <div style={{ minWidth: 0 }}>
      <Button
        id={`${id}-summary`}
        variant="ghost"
        fullWidth
        icon={expanded ? 'chevron-down' : 'chevron-right'}
        aria-expanded={expanded}
        aria-controls={`${id}-content`}
        onClick={toggle}
        style={summaryStyle}
      >
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{summary}</span>
      </Button>
      <section
        id={`${id}-content`}
        aria-labelledby={`${id}-summary`}
        hidden={!expanded}
        style={regionStyle}
      >
        {children}
      </section>
    </div>
  );
}
