import type { ReactNode } from 'react';
import { monoText } from '../../../../../packages/admin-shell/src/components/styles.ts';

export const codeStyle = {
  ...monoText,
  background: 'var(--surface-sunken)',
  borderRadius: 'var(--radius-sm)',
  padding: 'var(--space-1)',
} as const;

function safeLink(href: string): boolean {
  return (
    /^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(href) &&
    !/[\s\\]/.test(href) &&
    !Array.from(href).some((char) => char.charCodeAt(0) < 32)
  );
}

/** Text only by default: HTML is never parsed and links use an explicit protocol allowlist. */
export function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /`([^`\n]+)`|\*\*(.+?)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(([^)\n]+)\)/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(literal(text.slice(start, match.index), `text-${match.index}`));
    const [raw, code, bold, italic, label, href] = match;
    const key = match.index;
    if (code !== undefined)
      parts.push(
        <code key={key} translate="no" style={codeStyle}>
          {code}
        </code>,
      );
    else if (bold !== undefined) parts.push(<strong key={key}>{inline(bold)}</strong>);
    else if (italic !== undefined) parts.push(<em key={key}>{inline(italic)}</em>);
    else if (label !== undefined && href && safeLink(href))
      parts.push(
        <a
          key={key}
          href={href}
          style={{
            color: 'var(--brand-ink)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minInlineSize: 'var(--target)',
            minBlockSize: 'var(--target)',
            maxInlineSize: '100%',
            boxSizing: 'border-box',
            paddingInline: 'var(--space-2)',
            verticalAlign: 'middle',
            overflowWrap: 'anywhere',
          }}
        >
          {inline(label)}
        </a>,
      );
    else
      parts.push(
        <span key={key} translate="no">
          {raw}
        </span>,
      );
    start = match.index + raw.length;
  }
  parts.push(literal(text.slice(start), 'tail'));
  return parts;
}

/** Inert HTML source is sample data, like code, not interface copy. Never interpret it. */
function literal(text: string, key: string): ReactNode {
  return /<[^>]+>/.test(text) ? (
    <span key={key} translate="no">
      {text}
    </span>
  ) : (
    text
  );
}
