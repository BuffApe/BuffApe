// What went in or came out of a call: text as written, anything else as JSON, or "nothing".
import { useT } from '@buffcore/i18n/react';
import { JsonView } from '../../components/JsonView.tsx';
import { bodyText, captionText } from '../../components/styles.ts';

/** A payload: text as written, a value as JSON, nothing said plainly. Data, never translated. */
export function Payload({ value, label }: { value: unknown; label: string }) {
  const t = useT();
  if (value === null || value === undefined)
    return <span style={captionText}>{t('admin.ai.call.nothing')}</span>;
  if (typeof value !== 'string') return <JsonView value={value} label={label} />;
  return (
    <section aria-label={label}>
      <p
        translate="no"
        dir="auto"
        style={{
          ...bodyText,
          margin: 0,
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          borderRadius: 'var(--radius-control)',
          color: 'var(--text-strong)',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {value}
      </p>
    </section>
  );
}
