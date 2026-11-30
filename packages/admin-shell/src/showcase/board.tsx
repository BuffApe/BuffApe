// The showcase's layout: a component's states side by side, each under a caption. Development
// only, for a product's design/showcase.ts scenes (THEMING_AND_UI.md).
import type { CSSProperties, ReactNode } from 'react';
import { captionText } from '../components/styles.ts';

/** A page of one component's states: its name as the heading, the states wrapping side by side. */
export function Board({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div
      style={{
        height: '100%',
        overflow: 'auto',
        background: 'var(--surface-canvas)',
        padding: 'var(--space-6)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-5)',
      }}
    >
      {/* A component's name is code, not interface text: translators leave it alone. */}
      <h1
        translate="no"
        style={{
          margin: 0,
          fontFamily: 'var(--font-display)',
          fontSize: 'var(--font-size-heading-3)',
          lineHeight: 'var(--line-height-heading-3)',
          fontWeight: 'var(--weight-heading)',
          color: 'var(--text-strong)',
        }}
      >
        {name}
      </h1>
      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-5)', alignItems: 'start' }}
      >
        {children}
      </div>
    </div>
  );
}

/** One state: its caption above it. `wide` takes the board's full width (lists, frames). */
export function State({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        flex: wide ? '1 1 100%' : '0 1 auto',
        minWidth: 0,
      }}
    >
      <h2 style={{ margin: 0, ...captionText }}>{label}</h2>
      {children}
    </section>
  );
}

/** Sample data (a made-up name, an address): shown as it is, never translated. */
export function Data({ children }: { children: string }) {
  return <span translate="no">{children}</span>;
}

/** Taps do nothing in the showcase. */
export const tap = () => {};

/** States that sit in a row, wrapping. */
export const row: CSSProperties = {
  display: 'flex',
  gap: 'var(--space-2)',
  alignItems: 'center',
  flexWrap: 'wrap',
};
