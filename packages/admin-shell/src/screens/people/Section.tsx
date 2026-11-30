// A heading over a list inside a detail view (a list is already a surface: no panel around it).
import type { ReactNode } from 'react';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-display)',
          fontSize: 'var(--font-size-body-sm)',
          lineHeight: 'var(--line-height-body-sm)',
          fontWeight: 'var(--weight-heading)',
          color: 'var(--text-strong)',
        }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}
