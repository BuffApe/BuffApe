// What the sign-in forms share.
import type { FormEvent } from 'react';

export const formStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
} as const;
export const submit = (fn: () => void) => (e: FormEvent) => {
  e.preventDefault();
  fn();
};
