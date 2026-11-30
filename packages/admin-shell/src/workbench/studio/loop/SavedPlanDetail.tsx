import { useLocale, useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';

const sectionKeys = {
  change: ['goal', 'scope', 'screens', 'data', 'steps', 'checks'],
  journey: ['base', 'steps', 'alternate', 'failure', 'end'],
} as const;
type Key = (typeof sectionKeys)[keyof typeof sectionKeys][number] | 'branches';
const heading = {
  margin: 0,
  color: 'var(--text-strong)',
  fontSize: 'var(--font-size-body)',
  fontWeight: 'var(--weight-heading)',
} as const;

/** The approved FU34d card body, shared by saved changes and journeys. Text is never HTML. */
export function SavedPlanDetail({
  kind,
  file,
  sections,
  id: givenId,
  truncated,
}: {
  kind: keyof typeof sectionKeys;
  file: string;
  sections: Partial<Record<Key, readonly string[]>>;
  id?: string;
  truncated?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const hasBranches = sections.branches?.some((line) => line.trim());
  const keys: readonly Key[] =
    kind === 'journey' && hasBranches
      ? ['base', 'steps', 'alternate', 'failure', 'branches', 'end']
      : sectionKeys[kind];
  const present = keys.flatMap((key) => {
    const lines = sections[key]?.filter((line) => line.trim()) ?? [];
    return lines.length ? [{ key, lines }] : [];
  });
  const missing = sectionKeys[kind].filter(
    (key) =>
      !present.some((section) => section.key === key) &&
      !(hasBranches && (key === 'alternate' || key === 'failure')),
  );
  return (
    <div
      id={id}
      style={{
        ...bodyText,
        display: 'grid',
        gap: 'var(--space-4)',
        minInlineSize: 0,
        overflowWrap: 'anywhere',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        paddingBlockStart: 'var(--space-3)',
      }}
    >
      <code translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
        {file}
      </code>
      {truncated && (
        <p role="note" style={{ margin: 0 }}>
          {t('studio.loop.planning.detail.truncated')}
        </p>
      )}
      {!truncated && missing.length > 0 && (
        <p
          role="note"
          style={{
            margin: 0,
            padding: 'var(--space-3)',
            background: 'var(--surface-sunken)',
            borderRadius: 'var(--radius-panel)',
          }}
        >
          {t('studio.loop.planning.detail.missing', {
            sections: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
              missing.map((key) => t(`studio.loop.planning.detail.${key}`)),
            ),
          })}
        </p>
      )}
      {present.map(({ key, lines }) => (
        <DetailSection key={key} section={key} lines={lines} id={id} />
      ))}
      <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
        {t('studio.loop.planning.detail.readOnly')}
      </p>
    </div>
  );
}

function DetailSection({
  section,
  lines,
  id,
}: {
  section: Key;
  lines: readonly string[];
  id: string;
}) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <section
      aria-labelledby={`${id}-${section}`}
      style={{ display: 'grid', gap: 'var(--space-2)' }}
    >
      <h3 id={`${id}-${section}`} style={heading}>
        {t(`studio.loop.planning.detail.${section}`)}
      </h3>
      {section === 'steps' ? (
        <ol
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: 'var(--space-2)',
          }}
        >
          {lines.map((line, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: static text has no child state; repeated saved lines are valid.
              key={i}
              style={{ display: 'flex', gap: 'var(--space-2)', minInlineSize: 0 }}
            >
              <span
                aria-hidden="true"
                style={{
                  ...captionText,
                  color: 'var(--text-strong)',
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                }}
              >
                {new Intl.NumberFormat(locale).format(i + 1)}.
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      ) : (
        lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text has no child state; repeated saved lines are valid.
          <p key={i} style={{ margin: 0 }}>
            {line}
          </p>
        ))
      )}
    </section>
  );
}
