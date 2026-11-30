import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import type { Block } from './markdown-blocks.ts';
import { inline } from './markdown-inline.tsx';

const cell: CSSProperties = {
  padding: 'var(--space-3)',
  textAlign: 'start',
  verticalAlign: 'top',
  borderBlockEnd: 'var(--border-width-hairline) solid var(--border-default)',
  maxInlineSize: 'calc(var(--space-6) * 12)',
  overflowWrap: 'anywhere',
};

/** Inline borders mark the clipped edges; the focusable region keeps every column reachable. */
export function MarkdownTable({ block }: { block: Extract<Block, { kind: 'table' }> }) {
  const t = useT();
  return (
    <section
      aria-label={t('studio.frame.panel.tableRegion')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: this overflow region must be keyboard scrollable
      tabIndex={0}
      style={{
        minInlineSize: 0,
        maxInlineSize: '100%',
        overflowX: 'auto',
        borderInline: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-sm)',
      }}
    >
      <table
        style={{
          inlineSize: '100%',
          minInlineSize: block.header.length > 3 ? 'max-content' : '100%',
          borderCollapse: 'collapse',
          color: 'var(--text-strong)',
        }}
      >
        <caption style={{ textAlign: 'start', paddingBlockEnd: 'var(--space-2)' }}>
          {t('studio.frame.panel.tableHelp')}
        </caption>
        <thead style={{ background: 'var(--surface-sunken)' }}>
          <tr>
            {block.header.map((text, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns can share labels
              <th key={n} scope="col" style={cell}>
                {inline(text)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static rows can repeat
            <tr key={n}>
              {row.map((text, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns have no persistent identity
                <td key={c} style={cell}>
                  {inline(text)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
