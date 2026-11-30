// CopyButton: copy a code or ID to the clipboard.
import { useState } from 'react';
import { Button } from './Button.tsx';

export interface CopyButtonProps {
  text: string;
  label: string;
  /** Said for a moment after copying. */
  copiedLabel: string;
  size?: 'sm' | 'md';
}

/** Copy a code or ID to the clipboard. */
export function CopyButton({ text, label, copiedLabel, size = 'sm' }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Button
      variant="secondary"
      size={size}
      icon={copied ? 'check' : 'copy'}
      onClick={copy}
      aria-live="polite"
    >
      {copied ? copiedLabel : label}
    </Button>
  );
}
