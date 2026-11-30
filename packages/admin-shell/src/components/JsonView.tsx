// JsonView: any value as indented, readable JSON. The default way the console shows content.
import { monoText } from './styles.ts';

export interface JsonViewProps {
  value: unknown;
  /** Names the block for screen readers: "Content of welcome". */
  label?: string;
}

/** A value as indented JSON in the mono face. Always left to right; long lines wrap. */
export function JsonView({ value, label }: JsonViewProps) {
  const text = value === undefined ? '' : JSON.stringify(value, null, 2);
  return (
    <section aria-label={label}>
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable block must take focus so the keyboard can scroll it
        tabIndex={0}
        // Data, not interface text: page translators and the prototype's text check leave it alone.
        translate="no"
        style={{
          ...monoText,
          margin: 0,
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          borderRadius: 'var(--radius-control)',
          color: 'var(--text-body)',
          overflow: 'auto',
          maxHeight: '24rem',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          direction: 'ltr',
        }}
      >
        {text}
      </pre>
    </section>
  );
}
